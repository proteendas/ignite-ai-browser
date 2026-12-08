import { useEffect, useRef, useState } from 'react';
import { isAutomatable, listOpenTabs, readPage, readTabs, type OpenTab } from '@/lib/page';
import { updateSettings } from '@/lib/sync';
import { faviconUrl, hostOf } from '@/lib/websearch';
import type { AccountState, Attachment, Settings, Source } from '@/shared/types';
import { openSettings } from '@/ui/components/Account';
import { Composer, engineOptions, modeToRequest, readAttachments, type ComposerMode } from '@/ui/components/Composer';
import { Button, IconButton } from '@/ui/components/controls';
import { MessageList, SourceList } from '@/ui/components/Messages';
import { Icon } from '@/ui/icons';
import type { useChat } from '@/ui/useChat';
import type { ActiveTabInfo } from './useActiveTab';

const QUICK = [
  { icon: 'list-ul', text: 'Summarize this page' },
  { icon: 'lightbulb', text: 'What are the key takeaways?' },
  { icon: 'question-circle', text: 'Explain this like I’m new to the topic' },
  { icon: 'translate', text: 'Translate the main content to English' },
];

export function AskView({
  chat,
  tab,
  settings,
  account,
  keys,
  draft,
  setDraft,
  includePage,
  setIncludePage,
  autoSend,
  onAutoSent,
  onAct,
}: {
  chat: ReturnType<typeof useChat>;
  tab: ActiveTabInfo | null;
  settings: Settings;
  account: AccountState;
  keys: Partial<Record<string, string>>;
  draft: string;
  setDraft: (v: string) => void;
  includePage: boolean;
  setIncludePage: (v: boolean) => void;
  autoSend: boolean;
  onAutoSent: () => void;
  onAct: (task: string) => void;
}) {
  const [mode, setMode] = useState<ComposerMode>('chat');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [contextTabs, setContextTabs] = useState<OpenTab[]>([]);

  useEffect(() => {
    const load = () => void listOpenTabs().then((all) => setOpenTabs(all.filter((t) => t.id !== tab?.id)));
    load();
    chrome.tabs.onUpdated.addListener(load);
    chrome.tabs.onRemoved.addListener(load);
    return () => {
      chrome.tabs.onUpdated.removeListener(load);
      chrome.tabs.onRemoved.removeListener(load);
    };
  }, [tab?.id]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canUsePage = isAutomatable(tab?.url);
  const usingStudio = settings.engine === 'studio' || (settings.engine === 'auto' && account.signedIn);
  const effectiveMode = !usingStudio && mode === 'docs' ? 'chat' : mode;

  useEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message) return;
    setDraft('');
    setNotice(null);
    let page;
    if (includePage && canUsePage && tab) {
      try {
        page = await readPage(tab.id);
      } catch {
        setNotice('Couldn’t read this page — answering without it.');
      }
    }
    const pages = contextTabs.length ? await readTabs(contextTabs.map((t) => t.id)) : undefined;
    void chat.send({ message, page, pages, attachments, ...modeToRequest(effectiveMode) });
    setAttachments([]);
    setContextTabs([]);
  };

  useEffect(() => {
    if (autoSend && draft) {
      onAutoSent();
      void send(draft);
    }
  }, [autoSend]);

  const pageChip = tab && (
    <button
      type="button"
      disabled={!canUsePage}
      onClick={() => setIncludePage(!includePage)}
      aria-pressed={includePage && canUsePage}
      title={canUsePage ? (includePage ? 'Using this page as context — click to stop' : 'Use this page as context') : 'This page can’t be read'}
      className={`press focus-ignite mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] disabled:opacity-50 ${
        includePage && canUsePage ? 'chip-on' : 'glass-chip text-content-muted'
      }`}
    >
      {canUsePage ? <img src={faviconUrl(tab.url, 16)} alt="" className="h-3.5 w-3.5 rounded-sm" /> : <Icon name="slash-circle" />}
      <span className="truncate">{canUsePage ? tab.title || hostOf(tab.url) : 'Page context unavailable'}</span>
      {canUsePage && <Icon name={includePage ? 'check2' : 'plus-lg'} className="text-[11px]" />}
    </button>
  );

  if (sources) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-10 items-center gap-1 px-2">
          <IconButton icon="arrow-left" label="Back to answer" onClick={() => setSources(null)} />
          <span className="text-[13px] font-medium text-content">Sources · {sources.length}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          <SourceList sources={sources} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4">
        {chat.messages.length === 0 && !chat.loading ? (
          <div className="flex h-full flex-col justify-end pb-4">
            <h2 className="font-display text-[19px] font-semibold tracking-[-0.015em] text-content">Ask about this page</h2>
            <p className="mt-1 text-[12.5px] text-content-muted">Or anything else — the page is only used when the chip below is on.</p>
            <ul className="mt-4 space-y-2">
              {QUICK.map((q) => (
                <li key={q.text}>
                  <button
                    disabled={!canUsePage}
                    onClick={() => void send(q.text)}
                    className="panel hover-glow press focus-ignite flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-[13px] font-medium text-content disabled:opacity-40 disabled:shadow-none"
                  >
                    <span className="icon-tile h-8 w-8 text-[14px]">
                      <Icon name={q.icon} />
                    </span>
                    {q.text}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="pb-6 pt-3">
            <MessageList
              compact
              messages={chat.messages}
              streaming={chat.streaming}
              status={chat.status}
              trail={chat.trail}
              actions={{
                onAct: (q, a) => onAct(`Help me act on this in my browser: ${q}\n\nWhat I found so far:\n${a.content.slice(0, 1200)}`),
                onCopied: chat.copied,
                onRate: (m, r) => void chat.rate(m, r),
                onRewrite: () => void chat.rewrite({ ...modeToRequest(effectiveMode) }),
                onRelated: (q) => void send(q),
                onShowSources: setSources,
              }}
            />
          </div>
        )}
        {(chat.error || notice) && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-ignite/10 px-3 py-2.5 text-[12.5px] text-content" role="alert">
            <Icon name="exclamation-octagon" className="mt-0.5 text-ignite-light" />
            <div className="min-w-0 flex-1">{chat.error ?? notice}</div>
            {chat.error && /settings|sign in|api key/i.test(chat.error) && (
              <Button size="sm" onClick={() => openSettings('engine')}>Fix</Button>
            )}
          </div>
        )}
      </div>
      <div className="shrink-0 px-3 pb-3">
        <Composer
          variant="panel"
          value={draft}
          onChange={setDraft}
          onSubmit={() => void send(draft)}
          onStop={chat.stop}
          streaming={chat.streaming}
          placeholder={includePage && canUsePage ? 'Ask about this page…' : 'Ask anything…'}
          engine={settings.engine}
          engines={engineOptions(settings, account, keys)}
          onEngine={(e) => void updateSettings({ engine: e })}
          mode={effectiveMode}
          onMode={setMode}
          showDocs={usingStudio}
          attachments={attachments}
          onAttach={(files) =>
            void readAttachments(files).then(({ ok, rejected }) => {
              setAttachments((prev) => [...prev, ...ok]);
              if (rejected.length) setNotice(`Skipped ${rejected.join(', ')} — only text and code files up to 1 MB.`);
            })
          }
          onRemoveAttachment={(name) => setAttachments((a) => a.filter((x) => x.name !== name))}
          leading={pageChip}
          tabs={{ available: openTabs, selected: contextTabs, onChange: setContextTabs }}
          autoFocus
        />
      </div>
    </div>
  );
}
