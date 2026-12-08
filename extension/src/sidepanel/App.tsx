import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/shared/defaults';
import { openSettings } from '@/ui/components/Account';
import { IconButton } from '@/ui/components/controls';
import { Backdrop, IgniteMark } from '@/ui/components/Glass';
import { useAccount, useApplyTheme, useKeyPreviews, useSettings } from '@/ui/hooks';
import { useChat } from '@/ui/useChat';
import { AgentView } from './AgentView';
import { AskView } from './AskView';
import { useActiveTab } from './useActiveTab';
import { Icon } from '@/ui/icons';

type Mode = 'ask' | 'agent';

interface PendingPrompt {
  mode: Mode;
  text: string;
  includePage?: boolean;
  autoSend?: boolean;
  at: number;
}

/** Segmented control with a sliding red indicator — IgniteAI Studio's mode toggle. */
function Segmented({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  const items: { id: Mode; label: string; icon: string }[] = [
    { id: 'ask', label: 'Ask', icon: 'chat-dots' },
    { id: 'agent', label: 'Agent', icon: 'magic' },
  ];
  return (
    <div role="tablist" aria-label="Assistant mode" className="relative grid grid-cols-2 rounded-md border border-surface-3 bg-surface-2 p-0.5">
      <span
        aria-hidden="true"
        className="segment-on absolute bottom-0.5 top-0.5 w-[calc(50%-2px)] rounded transition-transform duration-300 ease-liquid"
        style={{ transform: `translateX(${value === 'ask' ? '0' : '100%'})`, left: 2 }}
      />
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={`focus-ignite relative inline-flex h-7 items-center justify-center gap-1.5 rounded px-3 text-[12.5px] font-medium transition-colors ${
            value === it.id ? 'text-white' : 'text-content-muted hover:text-content'
          }`}
        >
          <Icon name={it.icon} className="text-[13px]" />
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function App() {
  const settings = useSettings();
  const account = useAccount();
  const keys = useKeyPreviews();
  const tab = useActiveTab();
  useApplyTheme(settings);

  const chat = useChat();
  const [mode, setMode] = useState<Mode>('ask');
  const [draft, setDraft] = useState('');
  const [includePage, setIncludePage] = useState(true);
  const [autoSend, setAutoSend] = useState(false);
  const [agentSeed, setAgentSeed] = useState('');

  // Prompts handed over from the context menu / other entry points.
  useEffect(() => {
    const consume = (p: PendingPrompt | undefined) => {
      if (!p || Date.now() - p.at > 30_000) return;
      void chrome.storage.session.remove(STORAGE_KEYS.pendingPrompt);
      setMode(p.mode);
      if (p.mode === 'agent') {
        setAgentSeed(p.text);
      } else {
        chat.reset();
        setDraft(p.text);
        setIncludePage(p.includePage ?? true);
        setAutoSend(Boolean(p.autoSend));
      }
    };
    void chrome.storage.session.get(STORAGE_KEYS.pendingPrompt).then((r) => consume(r[STORAGE_KEYS.pendingPrompt] as PendingPrompt));
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[STORAGE_KEYS.pendingPrompt]?.newValue) {
        consume(changes[STORAGE_KEYS.pendingPrompt].newValue as PendingPrompt);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
    // chat.reset is stable (useCallback with no deps).
  }, [chat.reset]);

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <Backdrop />
      <header className="relative z-10 flex h-12 shrink-0 items-center gap-2 border-b border-surface-3 bg-surface-1 px-3">
        <IgniteMark className="text-[22px] text-ignite" label="IgniteAI" />
        <div className="min-w-0 flex-1">
          <Segmented value={mode} onChange={setMode} />
        </div>
        {mode === 'ask' && chat.messages.length > 0 && (
          <IconButton icon="pencil-square" label="New chat" onClick={() => chat.reset()} />
        )}
        <IconButton icon="gear" label="Settings" onClick={() => openSettings()} />
      </header>
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col">
        {mode === 'ask' ? (
          <AskView
            chat={chat}
            tab={tab}
            settings={settings}
            account={account}
            keys={keys}
            draft={draft}
            setDraft={setDraft}
            includePage={includePage}
            setIncludePage={setIncludePage}
            autoSend={autoSend}
            onAutoSent={() => setAutoSend(false)}
            onAct={(task) => {
              setAgentSeed(task);
              setMode('agent');
            }}
          />
        ) : (
          <AgentView tab={tab} settings={settings} keys={keys} seed={agentSeed} />
        )}
      </div>
    </div>
  );
}
