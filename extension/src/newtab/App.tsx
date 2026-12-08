import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listAllThreads, pinThread, removeThread, renameThread, threadToMarkdown } from '@/lib/engine';
import { listOpenTabs, readTabs, type OpenTab } from '@/lib/page';
import { refreshAccount, studioPageUrl } from '@/lib/studio';
import { pullFromAccount, updateSettings } from '@/lib/sync';
import { SEARCH_URLS, STORAGE_KEYS } from '@/shared/defaults';
import type { Attachment, EngineChoice, Source, ThreadSummary } from '@/shared/types';
import { openSettings } from '@/ui/components/Account';
import { Composer, engineOptions, modeToRequest, readAttachments, type ComposerMode } from '@/ui/components/Composer';
import { Button, IconButton, Menu } from '@/ui/components/controls';
import { Backdrop, IgniteMark, Kbd, Logo } from '@/ui/components/Glass';
import { MessageList, SourceList, downloadText } from '@/ui/components/Messages';
import { relativeTime, useAccount, useApplyTheme, useKeyPreviews, useSettings, useSyncState } from '@/ui/hooks';
import { faviconUrl } from '@/lib/websearch';
import { Icon } from '@/ui/icons';
import { useChat } from '@/ui/useChat';
import { ImagesTab, VideosTab } from './MediaTabs';
import { MOD_KEY, Sidebar } from './Sidebar';
import { CustomizePanel, Wallpaper, Widgets, useNtpPrefs, useWallpaper } from './Widgets';

const NARROW = 960;
type Tab = 'answer' | 'links' | 'images' | 'videos';

const SUGGESTIONS = [
  { icon: 'newspaper', text: 'What happened in AI this week?' },
  { icon: 'airplane', text: 'Plan a 3-day weekend in Lisbon on a budget' },
  { icon: 'code-slash', text: 'Explain React Server Components with an example' },
  { icon: 'graph-up-arrow', text: 'Compare the top open-weight LLMs for coding' },
];

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function App() {
  const settings = useSettings();
  const account = useAccount();
  const sync = useSyncState();
  const keys = useKeyPreviews();
  useApplyTheme(settings);

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<ComposerMode>(settings.webSearch ? 'search' : 'chat');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('answer');
  const [panelSources, setPanelSources] = useState<Source[] | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [contextTabs, setContextTabs] = useState<OpenTab[]>([]);
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('ignite-sidebar') !== 'hidden' && window.innerWidth >= NARROW);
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
  const inThread = chat.messages.length > 0 || chat.loading;
  const [ntp, setNtp] = useNtpPrefs();
  const wallpaper = useWallpaper(ntp.wallpaper === 'image');
  const [customizing, setCustomizing] = useState(false);

  const lastQuestion = useMemo(() => [...chat.messages].reverse().find((m) => m.role === 'user')?.content ?? '', [chat.messages]);
  const lastSources = useMemo(() => [...chat.messages].reverse().find((m) => m.role === 'assistant' && m.sources?.length)?.sources ?? [], [chat.messages]);
  const allSources = useMemo(() => {
    const seen = new Set<string>();
    return chat.messages
      .filter((m) => m.role === 'assistant')
      .flatMap((m) => m.sources ?? [])
      .filter((s) => !seen.has(s.url) && seen.add(s.url));
  }, [chat.messages]);

  useEffect(() => setMode((m) => (m === 'docs' ? m : settings.webSearch ? 'search' : 'chat')), [settings.webSearch]);
  useEffect(() => {
    if (!usingStudio && mode === 'docs') setMode('search');
  }, [usingStudio, mode]);
  useEffect(() => {
    void reloadThreads();
  }, [reloadThreads, account.signedIn, account.studioUrl]);
  useEffect(() => {
    void refreshAccount().then(async (a) => {
      if (a.signedIn) await pullFromAccount();
    });
  }, []);
  useEffect(() => {
    if (!chat.streaming) void reloadThreads();
  }, [chat.streaming, reloadThreads]);
  // Keep the list of open tabs fresh — they can be attached as context with @.
  useEffect(() => {
    const load = () => void listOpenTabs().then(setOpenTabs);
    load();
    chrome.tabs.onUpdated.addListener(load);
    chrome.tabs.onRemoved.addListener(load);
    chrome.tabs.onCreated.addListener(load);
    return () => {
      chrome.tabs.onUpdated.removeListener(load);
      chrome.tabs.onRemoved.removeListener(load);
      chrome.tabs.onCreated.removeListener(load);
    };
  }, []);
  useEffect(() => setContextTabs((sel) => sel.filter((t) => openTabs.some((o) => o.id === t.id))), [openTabs]);

  useEffect(() => {
    const onResize = () => window.innerWidth < NARROW && setSidebar(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Omnibox keyword ("ai …") and other entry points arrive as ?q=
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('q');
    if (q && !autoSent.current) {
      autoSent.current = true;
      history.replaceState(null, '', location.pathname);
      void chat.send({ message: q, ...modeToRequest(settings.webSearch ? 'search' : 'chat') });
    }
  }, []);

  const newChat = useCallback(() => {
    chat.reset();
    setDraft('');
    setAttachments([]);
    setTab('answer');
    setPanelSources(null);
  }, [chat]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        newChat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newChat]);

  // Follow the stream unless the user has scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [chat.messages, atBottom]);

  const ask = async (message: string, tabsOverride?: OpenTab[]) => {
    if (!message.trim()) return;
    setTab('answer');
    setAtBottom(true);
    const withTabs = tabsOverride ?? contextTabs;
    const pages = withTabs.length ? await readTabs(withTabs.map((t) => t.id)) : undefined;
    // With tabs attached, answer from them rather than a web search unless the user picked Search explicitly.
    const req = modeToRequest(usingStudio ? mode : mode === 'docs' ? 'search' : mode);
    void chat.send({ message, ...req, web: withTabs.length && tabsOverride ? false : req.web, attachments, pages });
    setAttachments([]);
    setContextTabs([]);
  };

  // "Act on this": hand the question + answer to the agent in the side panel.
  const actOn = (question: string, answer: { content: string }) => {
    openPanel();
    void chrome.storage.session.set({
      [STORAGE_KEYS.pendingPrompt]: {
        mode: 'agent',
        text: `Help me act on this in my browser: ${question}\n\nWhat I found so far:\n${answer.content.slice(0, 1200)}`,
        at: Date.now(),
      },
    });
  };

  const submit = () => {
    const message = draft.trim();
    if (!message) return;
    setDraft('');
    void ask(message);
  };

  const attach = async (files: FileList) => {
    const { ok, rejected } = await readAttachments(files);
    setAttachments((prev) => [...prev.filter((p) => !ok.some((o) => o.name === p.name)), ...ok]);
    setNotice(rejected.length ? `Only text and code files up to 1 MB can be attached (skipped ${rejected.join(', ')}).` : null);
  };

  const setEngine = (e: EngineChoice) => void updateSettings({ engine: e });
  const toggleSidebar = (v: boolean) => {
    setSidebar(v);
    localStorage.setItem('ignite-sidebar', v ? 'shown' : 'hidden');
  };

  const exportThread = () => threadToMarkdown(chat.thread?.title || lastQuestion || 'IgniteAI chat', chat.messages);

  const composer = (variant: 'hero' | 'dock') => (
    <Composer
      variant={variant}
      value={draft}
      onChange={setDraft}
      onSubmit={submit}
      onStop={chat.stop}
      streaming={chat.streaming}
      placeholder={variant === 'hero' ? 'Ask anything — type @ to bring in an open tab' : 'Ask a follow-up…'}
      engine={settings.engine}
      engines={engines}
      onEngine={setEngine}
      mode={mode}
      onMode={setMode}
      showDocs={usingStudio}
      attachments={attachments}
      onAttach={(f) => void attach(f)}
      onRemoveAttachment={(name) => setAttachments((a) => a.filter((x) => x.name !== name))}
      autoFocus={variant === 'hero'}
      tabs={{ available: openTabs, selected: contextTabs, onChange: setContextTabs }}
    />
  );

  const tabs: { id: Tab; label: string; icon: string; count?: number }[] = [
    { id: 'answer', label: 'Answer', icon: 'ignite' },
    { id: 'links', label: 'Links', icon: 'link', count: allSources.length || undefined },
    { id: 'images', label: 'Images', icon: 'image' },
    { id: 'videos', label: 'Videos', icon: 'video' },
  ];

  const sourcesOpen = Boolean(panelSources?.length) && tab === 'answer';

  return (
    <div className="relative flex h-full overflow-hidden">
      {wallpaper && !inThread ? <Wallpaper url={wallpaper} dim={ntp.dim} /> : <Backdrop />}

      {sidebar && (
        <Sidebar
          threads={threads}
          activeId={chat.thread?.id ?? null}
          account={account}
          sync={sync}
          accountError={accountError}
          onNew={newChat}
          onOpen={(t) => {
            setTab('answer');
            setPanelSources(null);
            setAtBottom(true);
            void chat.open(t);
          }}
          onChanged={() => void reloadThreads()}
          onCollapse={() => toggleSidebar(false)}
        />
      )}

      <main className="relative z-[1] flex min-w-0 flex-1 flex-col">
        {!inThread ? (
          <>
            <header className="flex h-12 shrink-0 items-center gap-1 px-3">
              {!sidebar && (
                <>
                  <IconButton icon="layout-sidebar" label="Show sidebar" onClick={() => toggleSidebar(true)} />
                  <IconButton icon="pencil-square" label="New chat" onClick={newChat} />
                </>
              )}
              <div className="flex-1" />
              <IconButton icon="layout-sidebar-reverse" label="Open assistant panel" onClick={openPanel} />
            </header>
            <div className="flex flex-1 flex-col items-center overflow-y-auto px-6 pb-16 pt-[14vh]">
              <div className="w-full max-w-[680px] animate-fade-up">
                <div className="mb-7 flex items-center justify-center gap-3">
                  <Logo size={36} />
                  <h1 className="font-display text-[30px] font-semibold tracking-[-0.025em] text-content">
                    {account.signedIn && account.user?.name ? `${greeting()}, ${account.user.name.split(' ')[0]}` : 'What do you want to know?'}
                  </h1>
                </div>

                {noEngine && (
                  <div className="panel mb-3 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
                    <Icon name="plug" className="text-[18px] text-content-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-content">Connect an AI engine to start</div>
                      <div className="text-[12px] text-content-muted">Sign in to IgniteAI Studio, add an API key, or use a local model.</div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => openSettings('engine')}>Set up AI</Button>
                    <Button size="sm" variant="primary" onClick={() => openSettings('account')}>Sign in</Button>
                  </div>
                )}

                {composer('hero')}
                {notice && <p className="mt-2 px-1 text-[12px] text-content-muted">{notice}</p>}

                {draft.trim() ? (
                  <div className="mt-3 flex justify-center">
                    <a
                      href={`${SEARCH_URLS[settings.searchEngine]}${encodeURIComponent(draft.trim())}`}
                      className="focus-ignite inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] text-content-muted hover:bg-content/[0.05] hover:text-content"
                    >
                      <Icon name="search" /> Search {({ google: 'Google', duckduckgo: 'DuckDuckGo', bing: 'Bing', brave: 'Brave' } as const)[settings.searchEngine]} instead
                    </a>
                  </div>
                ) : (
                  <div className="mt-8 space-y-7">
                    <Widgets prefs={ntp} />
                    {openTabs.length > 0 && (
                      <section aria-labelledby="open-tabs-h">
                        <div className="mb-2.5 flex items-center gap-2">
                          <h2 id="open-tabs-h" className="flex items-center gap-1.5 text-[12.5px] font-medium text-content-muted">
                            <Icon name="tabs" /> Your open tabs
                          </h2>
                          <div className="flex-1" />
                          <button
                            onClick={() => void ask('Summarize each of my open tabs in a few bullet points.', openTabs.slice(0, 8))}
                            className="press focus-ignite inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-content-muted hover:bg-content/[0.06] hover:text-content"
                          >
                            <IgniteMark className="text-ignite" /> Summarize my tabs
                          </button>
                          {openTabs.length > 1 && (
                            <button
                              onClick={() => void ask('Compare my open tabs side by side in a table, then recommend one.', openTabs.slice(0, 6))}
                              className="press focus-ignite inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-content-muted hover:bg-content/[0.06] hover:text-content"
                            >
                              <Icon name="switch" /> Compare them
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {openTabs.slice(0, 8).map((t) => {
                            const on = contextTabs.some((c) => c.id === t.id);
                            return (
                              <button
                                key={t.id}
                                onClick={() => setContextTabs((sel) => (on ? sel.filter((x) => x.id !== t.id) : [...sel, t]))}
                                aria-pressed={on}
                                title={on ? 'Attached — click to remove' : 'Attach this tab to your next question'}
                                className={`press focus-ignite inline-flex h-8 max-w-[230px] items-center gap-2 rounded-md px-2.5 text-[12.5px] ${
                                  on ? 'chip-on' : 'glass-chip text-content/85'
                                }`}
                              >
                                <img src={faviconUrl(t.url, 16)} alt="" className="h-4 w-4 shrink-0 rounded-sm" />
                                <span className="truncate">{t.title}</span>
                                {on && <Icon name="check2" className="text-[12px]" />}
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {threads.length > 0 ? (
                      <section aria-labelledby="recent-h">
                        <h2 id="recent-h" className="eyebrow mb-3">Pick up where you left off</h2>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {threads.slice(0, 3).map((t) => (
                            <button
                              key={`${t.source}:${t.id}`}
                              onClick={() => {
                                setTab('answer');
                                void chat.open(t);
                              }}
                              className="panel hover-glow press focus-ignite flex min-h-[84px] flex-col justify-between rounded-lg p-3.5 text-left"
                            >
                              <span className="line-clamp-2 text-[13px] font-medium leading-snug text-content">{t.title}</span>
                              <span className="mt-2 flex items-center gap-1.5 text-[11.5px] text-content-muted">
                                <Icon name={t.source === 'account' ? 'cloud' : 'laptop'} />
                                {relativeTime(t.updatedAt)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    ) : (
                      openTabs.length === 0 && (
                        <section aria-labelledby="try-h">
                          <h2 id="try-h" className="eyebrow mb-3">Quick actions</h2>
                          <ul className="grid gap-3 sm:grid-cols-2">
                            {SUGGESTIONS.map((sg) => (
                              <li key={sg.text}>
                                <button
                                  onClick={() => void ask(sg.text)}
                                  className="panel hover-glow press focus-ignite group flex w-full items-center gap-3 rounded-lg p-3 text-left"
                                >
                                  <span className="icon-tile h-9 w-9 text-[16px]">
                                    <Icon name={sg.icon} />
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-content">{sg.text}</span>
                                  <Icon name="arrow-right" className="shrink-0 text-content-muted transition-transform group-hover:translate-x-0.5" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )
                    )}
                  </div>
                )}

                <div className="mt-12 flex items-center justify-center gap-5 text-[12px] text-content-muted">
                  <div className="relative">
                    {customizing && <CustomizePanel prefs={ntp} onChange={setNtp} onClose={() => setCustomizing(false)} />}
                    <button
                      onClick={() => setCustomizing((c) => !c)}
                      aria-expanded={customizing}
                      className="press focus-ignite glass-chip inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium text-content"
                    >
                      <Icon name="sliders" /> Customize
                    </button>
                  </div>
                  <span className="flex items-center gap-1.5"><Kbd>{MOD_KEY}K</Kbd> New chat</span>
                  <span className="flex items-center gap-1.5"><Kbd>@</Kbd> Bring in a tab</span>
                  <span className="flex items-center gap-1.5"><Kbd>ai</Kbd> <Kbd>Space</Kbd> Ask from the address bar</span>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <header className="flex h-12 shrink-0 items-center gap-1 border-b border-surface-3 px-3">
              {!sidebar && <IconButton icon="layout-sidebar" label="Show sidebar" onClick={() => toggleSidebar(true)} />}
              <IconButton icon="arrow-left" label="New chat" onClick={newChat} />
              <nav role="tablist" aria-label="Result views" className="ml-1 flex h-full items-stretch">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`focus-ignite relative flex items-center gap-1.5 px-3 text-[13px] font-medium ${
                      tab === t.id ? 'text-content' : 'text-content-muted hover:text-content'
                    }`}
                  >
                    <Icon name={t.icon} className="text-[14px]" />
                    {t.label}
                    {t.count ? <span className="text-[11.5px] text-content-muted">{t.count}</span> : null}
                    {tab === t.id && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-content" />}
                  </button>
                ))}
              </nav>
              <div className="flex-1" />
              <Menu
                label="Chat options"
                items={[
                  {
                    icon: 'pencil',
                    label: 'Rename',
                    hidden: !chat.thread,
                    onSelect: async () => {
                      const title = prompt('Rename chat', chat.thread!.title);
                      if (title?.trim()) {
                        await renameThread(chat.thread!, title.trim());
                        void reloadThreads();
                      }
                    },
                  },
                  {
                    icon: 'pin-angle',
                    label: chat.thread?.pinned ? 'Unpin' : 'Pin',
                    hidden: !chat.thread,
                    onSelect: async () => {
                      await pinThread(chat.thread!, !chat.thread!.pinned);
                      void reloadThreads();
                    },
                  },
                  { icon: 'download', label: 'Export as Markdown', onSelect: () => downloadText('igniteai-chat.md', exportThread()) },
                  {
                    icon: 'box-arrow-up-right',
                    label: 'Open in IgniteAI Studio',
                    hidden: chat.thread?.source !== 'account',
                    onSelect: async () => void chrome.tabs.create({ url: await studioPageUrl('/chat') }),
                  },
                  {
                    icon: 'trash3',
                    label: 'Delete chat',
                    danger: true,
                    hidden: !chat.thread,
                    onSelect: async () => {
                      if (confirm('Delete this chat?')) {
                        await removeThread(chat.thread!);
                        newChat();
                        void reloadThreads();
                      }
                    },
                  },
                ]}
                trigger={({ toggle, ref }) => (
                  <button ref={ref} onClick={toggle} aria-label="Chat options" className="press focus-ignite inline-flex h-8 w-8 items-center justify-center rounded-lg text-[16px] text-content-muted hover:bg-content/[0.07] hover:text-content">
                    <Icon name="more" />
                  </button>
                )}
              />
              <Menu
                label="Share"
                items={[
                  { icon: 'copy', label: 'Copy as Markdown', onSelect: () => void navigator.clipboard.writeText(exportThread()) },
                  { icon: 'download', label: 'Download .md', onSelect: () => downloadText('igniteai-chat.md', exportThread()) },
                  {
                    icon: 'box-arrow-up-right',
                    label: 'Open in IgniteAI Studio',
                    hidden: chat.thread?.source !== 'account',
                    onSelect: async () => void chrome.tabs.create({ url: await studioPageUrl('/chat') }),
                  },
                ]}
                trigger={({ toggle, ref }) => (
                  <button ref={ref} onClick={toggle} className="press focus-ignite ml-1 inline-flex h-8 items-center gap-1.5 rounded-md bg-content px-3 text-[12.5px] font-medium text-base hover:opacity-90">
                    <Icon name="share" /> Share
                  </button>
                )}
              />
            </header>

            <div className="relative flex min-h-0 flex-1">
              <div
                ref={scrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
                }}
                className="min-w-0 flex-1 overflow-y-auto px-6"
              >
                <div className="mx-auto w-full max-w-[740px] pb-44 pt-8">
                  {chat.loading ? (
                    <div className="space-y-3 pt-2">
                      {[60, 96, 88, 72].map((w) => (
                        <div key={w} className="h-3 animate-pulse rounded-full bg-content/[0.07]" style={{ width: `${w}%` }} />
                      ))}
                    </div>
                  ) : tab === 'answer' ? (
                    <MessageList
                      messages={chat.messages}
                      streaming={chat.streaming}
                      status={chat.status}
                      trail={chat.trail}
                      actions={{
                        onCopied: chat.copied,
                        onRate: (m, r) => void chat.rate(m, r),
                        onRewrite: () => void chat.rewrite({ ...modeToRequest(usingStudio ? mode : mode === 'docs' ? 'search' : mode) }),
                        onRelated: (q) => void ask(q),
                        onAct: actOn,
                        onShowSources: (s) => setPanelSources((cur) => (cur === s ? null : s)),
                      }}
                    />
                  ) : tab === 'links' ? (
                    allSources.length ? (
                      <SourceList sources={allSources} />
                    ) : (
                      <p className="py-16 text-center text-[13px] text-content-muted">No web sources in this chat. Use Search mode to get sourced answers.</p>
                    )
                  ) : tab === 'images' ? (
                    <ImagesTab query={lastQuestion} sources={lastSources} />
                  ) : (
                    <VideosTab query={lastQuestion} sources={lastSources} />
                  )}
                  {chat.error && (
                    <div className="mt-6 flex items-start gap-3 rounded-xl bg-ignite/10 px-4 py-3 text-[13px] text-content" role="alert">
                      <Icon name="exclamation-octagon" className="mt-0.5 text-ignite-light" />
                      <div className="min-w-0 flex-1">{chat.error}</div>
                      {/settings|sign in|api key/i.test(chat.error) && (
                        <Button size="sm" onClick={() => openSettings('engine')}>Settings</Button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {sourcesOpen && (
                <aside className="hidden w-[320px] shrink-0 border-l border-surface-3 lg:flex lg:flex-col">
                  <div className="flex h-11 items-center justify-between px-4">
                    <span className="text-[13px] font-medium text-content">Sources · {panelSources!.length}</span>
                    <IconButton icon="x-lg" label="Close sources" onClick={() => setPanelSources(null)} />
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
                    <SourceList sources={panelSources!} />
                  </div>
                </aside>
              )}

              {!atBottom && tab === 'answer' && (
                <button
                  onClick={() => {
                    setAtBottom(true);
                    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
                  }}
                  aria-label="Scroll to latest"
                  className="glass press focus-ignite absolute bottom-36 left-1/2 inline-flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full text-[15px] text-content"
                >
                  <Icon name="arrow-down" />
                </button>
              )}

              <div className={`pointer-events-none absolute bottom-0 left-0 px-6 pb-5 pt-12 ${sourcesOpen ? 'right-0 lg:right-[320px]' : 'right-0'} bg-gradient-to-t from-base via-base/90 to-transparent`}>
                <div className="pointer-events-auto mx-auto w-full max-w-[740px]">
                  {notice && <p className="mb-2 px-1 text-[12px] text-content-muted">{notice}</p>}
                  {composer('dock')}
                </div>
              </div>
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
