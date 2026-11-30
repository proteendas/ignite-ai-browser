import { useCallback, useEffect, useRef, useState } from 'react';
import { listAllThreads } from '@/lib/engine';
import { refreshAccount } from '@/lib/studio';
import { pullFromAccount, updateSettings } from '@/lib/sync';
import { SEARCH_URLS } from '@/shared/defaults';
import type { ChatMode, EngineChoice, ThreadSummary } from '@/shared/types';
import { openSettings } from '@/ui/components/Account';
import { Composer, engineOptions } from '@/ui/components/Composer';
import { Button, IconButton } from '@/ui/components/controls';
import { EmberField, Kbd, Logo } from '@/ui/components/Glass';
import { MessageList } from '@/ui/components/Messages';
import { useAccount, useApplyTheme, useKeyPreviews, useSettings, useSyncState } from '@/ui/hooks';
import { useChat } from '@/ui/useChat';
import { Sidebar } from './Sidebar';

const SUGGESTIONS = [
  { icon: 'bi-newspaper', text: 'What happened in AI this week?' },
  { icon: 'bi-airplane', text: 'Plan a 3-day weekend in Lisbon on a budget' },
  { icon: 'bi-code-slash', text: 'Explain React Server Components with an example' },
  { icon: 'bi-graph-up-arrow', text: 'Compare the top open-weight LLMs for coding' },
];

export function App() {
  const settings = useSettings();
  const account = useAccount();
  const sync = useSyncState();
  const keys = useKeyPreviews();
  useApplyTheme(settings);

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [web, setWeb] = useState(settings.webSearch);
  const [mode, setMode] = useState<ChatMode>('general');
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('ignite-sidebar') !== 'hidden');
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);

  const reloadThreads = useCallback(async () => {
    const { threads: list, accountError: err } = await listAllThreads();
    setThreads(list);
    setAccountError(err);
  }, []);

  const chat = useChat(() => void reloadThreads());
  const engines = engineOptions(settings, account, keys);
  const usingStudio = settings.engine === 'studio' || (settings.engine === 'auto' && account.signedIn);
  const noEngine = !account.signedIn && engines.length <= 2;

  useEffect(() => setWeb(settings.webSearch), [settings.webSearch]);
  useEffect(() => {
    void reloadThreads();
  }, [reloadThreads, account.signedIn, account.studioUrl]);

  // Keep the account fresh when a new tab opens (cheap: one session request).
  useEffect(() => {
    void refreshAccount().then(async (a) => {
      if (a.signedIn) await pullFromAccount();
    });
  }, []);

  useEffect(() => {
    if (!chat.streaming) void reloadThreads();
  }, [chat.streaming, reloadThreads]);

  // Omnibox keyword ("ai …") and other entry points arrive as ?q=
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('q');
    if (q && !autoSent.current) {
      autoSent.current = true;
      history.replaceState(null, '', location.pathname);
      void chat.send({ message: q, web: settings.webSearch, mode: 'general' });
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        newChat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Follow the stream to the bottom unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const newChat = () => {
    chat.reset();
    setDraft('');
    setMode('general');
  };

  const submit = () => {
    const message = draft.trim();
    if (!message) return;
    setDraft('');
    void chat.send({ message, web: mode === 'grounded' ? false : web, mode: usingStudio ? mode : 'general' });
  };

  const setEngine = (e: EngineChoice) => void updateSettings({ engine: e });
  const toggleSidebar = (v: boolean) => {
    setSidebar(v);
    localStorage.setItem('ignite-sidebar', v ? 'shown' : 'hidden');
  };

  const inThread = chat.messages.length > 0 || chat.loading;

  const composer = (variant: 'hero' | 'dock') => (
    <Composer
      variant={variant}
      value={draft}
      onChange={setDraft}
      onSubmit={submit}
      onStop={chat.stop}
      streaming={chat.streaming}
      placeholder={variant === 'hero' ? 'Ask anything…' : 'Ask a follow-up…'}
      engine={settings.engine}
      engines={engines}
      onEngine={setEngine}
      web={web}
      onWeb={setWeb}
      mode={mode}
      onMode={setMode}
      showModes={usingStudio}
      autoFocus={variant === 'hero'}
    />
  );

  return (
    <div className="relative flex h-full overflow-hidden">
      <EmberField intensity={inThread ? 0.55 : 1} />

      {sidebar && (
        <Sidebar
          threads={threads}
          activeId={chat.thread?.id ?? null}
          account={account}
          sync={sync}
          accountError={accountError}
          onNew={newChat}
          onOpen={(t) => void chat.open(t)}
          onChanged={() => void reloadThreads()}
          onCollapse={() => toggleSidebar(false)}
        />
      )}

      <main className="relative z-[1] flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 px-4">
          {!sidebar && (
            <>
              <IconButton icon="bi-layout-sidebar" label="Show sidebar" onClick={() => toggleSidebar(true)} />
              <IconButton icon="bi-pencil-square" label="New chat" onClick={newChat} />
            </>
          )}
          {inThread && chat.thread && (
            <div className="flex min-w-0 items-center gap-2 pl-1">
              <span className="truncate text-[13.5px] font-medium text-content">{chat.thread.title || 'New chat'}</span>
              <span className="glass-chip inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] text-content-muted">
                <i className={`bi ${chat.thread.source === 'account' ? 'bi-cloud' : 'bi-laptop'}`} aria-hidden="true" />
                {chat.thread.source === 'account' ? 'Account' : 'This device'}
              </span>
            </div>
          )}
          <div className="flex-1" />
          <IconButton icon="bi-layout-sidebar-reverse" label="Open assistant panel" onClick={openPanel} />
        </header>

        {!inThread ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-16">
            <div className="w-full max-w-[720px] animate-fade-up">
              <div className="mb-8 flex flex-col items-center text-center">
                <Logo size={60} className="mb-5" />
                <h1 className="font-display text-[clamp(30px,4.4vw,44px)] font-bold leading-[1.05] tracking-[-0.03em] text-content">
                  Where should we <span className="bg-gradient-to-br from-ignite-400 to-ignite-600 bg-clip-text text-transparent">start</span>?
                </h1>
                <p className="mt-3 text-[15px] text-content-muted">Ask anything — answers come with sources, and your chats sync to your IgniteAI account.</p>
              </div>

              {noEngine && (
                <div className="glass mb-4 rounded-[22px] p-4">
                  <div className="relative z-[2] flex flex-wrap items-center gap-3">
                    <i className="bi bi-plug text-xl text-ignite-light" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold text-content">Connect an AI engine</div>
                      <div className="text-[12.5px] text-content-muted">Sign in to IgniteAI Studio, add an API key, or point at a local model.</div>
                    </div>
                    <Button size="sm" variant="primary" onClick={() => openSettings('account')}>Sign in</Button>
                    <Button size="sm" onClick={() => openSettings('engine')}>Set up AI</Button>
                  </div>
                </div>
              )}

              {composer('hero')}

              {draft.trim() && (
                <div className="mt-3 flex justify-center">
                  <a
                    href={`${SEARCH_URLS[settings.searchEngine]}${encodeURIComponent(draft.trim())}`}
                    className="focus-ignite rounded-full px-3 py-1 text-[12px] text-content-muted hover:bg-content/[0.07] hover:text-content"
                  >
                    <i className="bi bi-search mr-1.5" aria-hidden="true" />
                    Search {settings.searchEngine === 'duckduckgo' ? 'DuckDuckGo' : settings.searchEngine[0].toUpperCase() + settings.searchEngine.slice(1)} instead
                  </a>
                </div>
              )}

              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.text}
                    onClick={() => void chat.send({ message: s.text, web, mode: 'general' })}
                    className="liquid-press focus-ignite glass-chip inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] text-content/85 hover:text-content"
                  >
                    <i className={`bi ${s.icon} text-ignite-light`} aria-hidden="true" />
                    {s.text}
                  </button>
                ))}
              </div>

              <div className="mt-10 flex items-center justify-center gap-4 text-[11.5px] text-content-muted">
                <span className="flex items-center gap-1.5"><Kbd>⌘K</Kbd> New chat</span>
                <span className="flex items-center gap-1.5"><Kbd>ai</Kbd> + <Kbd>Space</Kbd> in the address bar</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-6">
              <div className="mx-auto w-full max-w-[780px] pb-44 pt-6">
                {chat.loading ? (
                  <div className="space-y-4 pt-4">
                    {[70, 95, 88, 60].map((w) => (
                      <div key={w} className="h-4 animate-shimmer rounded-full bg-[linear-gradient(90deg,rgb(var(--c-content)/0.06),rgb(var(--c-content)/0.14),rgb(var(--c-content)/0.06))] bg-[length:200%_100%]" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                ) : (
                  <MessageList messages={chat.messages} streaming={chat.streaming} status={chat.status} />
                )}
                {chat.error && (
                  <div className="mt-6 flex items-start gap-3 rounded-2xl bg-ignite/10 px-4 py-3 text-[13px] text-content" role="alert">
                    <i className="bi bi-exclamation-octagon mt-0.5 text-ignite-light" aria-hidden="true" />
                    <div className="min-w-0 flex-1">{chat.error}</div>
                    {/settings|sign in|api key/i.test(chat.error) && (
                      <Button size="sm" onClick={() => openSettings('engine')}>Settings</Button>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-5 pt-10">
              <div className="pointer-events-auto mx-auto w-full max-w-[780px]">{composer('dock')}</div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// chrome.sidePanel.open() must run synchronously inside the click (user
// gesture), so the window id is resolved ahead of time.
let currentWindowId: number | undefined;
void chrome.windows.getCurrent().then((w) => (currentWindowId = w.id));

function openPanel(): void {
  if (currentWindowId !== undefined) void chrome.sidePanel.open({ windowId: currentWindowId });
}
