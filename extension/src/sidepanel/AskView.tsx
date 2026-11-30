import { useEffect, useRef, useState } from 'react';
import { isAutomatable, readPage } from '@/lib/page';
import { updateSettings } from '@/lib/sync';
import { faviconUrl, hostOf } from '@/lib/websearch';
import type { AccountState, ChatMode, ProviderId, Settings } from '@/shared/types';
import { Composer, engineOptions } from '@/ui/components/Composer';
import { Logo } from '@/ui/components/Glass';
import { MessageList } from '@/ui/components/Messages';
import { Button } from '@/ui/components/controls';
import { openSettings } from '@/ui/components/Account';
import type { useChat } from '@/ui/useChat';
import type { ActiveTabInfo } from './useActiveTab';

const QUICK = [
  { icon: 'bi-list-ul', text: 'Summarize this page' },
  { icon: 'bi-lightbulb', text: 'What are the key takeaways?' },
  { icon: 'bi-question-circle', text: 'Explain this like I’m new to the topic' },
  { icon: 'bi-translate', text: 'Translate the main content to English' },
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
}: {
  chat: ReturnType<typeof useChat>;
  tab: ActiveTabInfo | null;
  settings: Settings;
  account: AccountState;
  keys: Partial<Record<ProviderId, string>>;
  draft: string;
  setDraft: (v: string) => void;
  includePage: boolean;
  setIncludePage: (v: boolean) => void;
  autoSend: boolean;
  onAutoSent: () => void;
}) {
  const [web, setWeb] = useState(false);
  const [mode, setMode] = useState<ChatMode>('general');
  const [pageError, setPageError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canUsePage = isAutomatable(tab?.url);
  const usingStudio = settings.engine === 'studio' || (settings.engine === 'auto' && account.signedIn);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message) return;
    setDraft('');
    setPageError(null);
    let page;
    if (includePage && canUsePage && tab) {
      try {
        page = await readPage(tab.id);
      } catch {
        setPageError('Couldn’t read this page — answering without it.');
      }
    }
    void chat.send({ message, page, web: mode === 'grounded' ? false : web, mode: usingStudio ? mode : 'general' });
  };

  useEffect(() => {
    if (autoSend && draft) {
      onAutoSent();
      void send(draft);
    }
    // Fires once per pending prompt; send() reads the latest state.
  }, [autoSend]);

  const pageChip = tab && (
    <button
      type="button"
      disabled={!canUsePage}
      onClick={() => setIncludePage(!includePage)}
      aria-pressed={includePage && canUsePage}
      title={canUsePage ? 'Include this page as context' : 'This page can’t be read'}
      className={`liquid-press focus-ignite mb-1 ml-1 inline-flex max-w-[calc(100%-8px)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] disabled:opacity-50 ${
        includePage && canUsePage ? 'nav-active text-content' : 'glass-chip text-content-muted line-through decoration-content-muted/50'
      }`}
    >
      {canUsePage ? <img src={faviconUrl(tab.url, 16)} alt="" className="h-3.5 w-3.5" /> : <i className="bi bi-slash-circle" aria-hidden="true" />}
      <span className="truncate">{canUsePage ? tab.title || hostOf(tab.url) : 'Page context unavailable'}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4">
        {chat.messages.length === 0 && !chat.loading ? (
          <div className="flex h-full flex-col justify-center pb-6">
            <Logo size={40} className="mb-4" />
            <h2 className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em] text-content">
              Ask about anything
              <br />
              <span className="text-content-muted">— including this page.</span>
            </h2>
            <div className="mt-5 grid gap-2">
              {QUICK.map((q) => (
                <button
                  key={q.text}
                  disabled={!canUsePage}
                  onClick={() => void send(q.text)}
                  className="liquid-press focus-ignite glass-chip flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-[13px] text-content/90 disabled:opacity-40"
                >
                  <i className={`bi ${q.icon} text-ignite-light`} aria-hidden="true" />
                  {q.text}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="pb-6 pt-3">
            <MessageList compact messages={chat.messages} streaming={chat.streaming} status={chat.status} />
          </div>
        )}
        {(chat.error || pageError) && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-ignite/10 px-3.5 py-3 text-[12.5px] text-content" role="alert">
            <i className="bi bi-exclamation-octagon mt-0.5 text-ignite-light" aria-hidden="true" />
            <div className="min-w-0 flex-1">{chat.error ?? pageError}</div>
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
          web={web}
          onWeb={setWeb}
          mode={mode}
          onMode={setMode}
          showModes={usingStudio}
          leading={pageChip}
          autoFocus
        />
      </div>
    </div>
  );
}
