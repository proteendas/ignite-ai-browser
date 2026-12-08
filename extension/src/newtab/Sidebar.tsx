import { useMemo, useRef, useState } from 'react';
import { pinThread, removeThread, renameThread } from '@/lib/engine';
import { studioPageUrl } from '@/lib/studio';
import type { AccountState, SyncState, ThreadSummary } from '@/shared/types';
import { AccountChip, openSettings } from '@/ui/components/Account';
import { IgniteMark } from '@/ui/components/Glass';
import { IconButton, Menu } from '@/ui/components/controls';
import { Icon } from '@/ui/icons';

export const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl ';

function groupOf(iso: string): string {
  const d = new Date(iso).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (d >= today.getTime()) return 'Today';
  if (d >= today.getTime() - day) return 'Yesterday';
  if (d >= today.getTime() - 7 * day) return 'Previous 7 days';
  if (d >= today.getTime() - 30 * day) return 'Previous 30 days';
  return 'Older';
}

function ThreadRow({ t, active, onOpen, onChanged }: { t: ThreadSummary; active: boolean; onOpen: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const commit = async () => {
    setEditing(false);
    if (title.trim() && title !== t.title) {
      await renameThread(t, title.trim());
      onChanged();
    }
  };
  if (editing) {
    return (
      <li>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commit();
            if (e.key === 'Escape') {
              setTitle(t.title);
              setEditing(false);
            }
          }}
          className="field h-8 w-full rounded-lg px-2.5 text-[13px] text-content outline-none"
        />
      </li>
    );
  }
  return (
    <li className="group relative">
      <button
        onClick={onOpen}
        title={t.title}
        className={`focus-ignite flex h-9 w-full items-center gap-2 rounded-md pl-3 pr-8 text-left text-[13.5px] font-medium transition-colors ${
          active ? 'selected' : 'text-content-muted hover:bg-surface-2 hover:text-content'
        }`}
      >
        <span className="truncate">{t.title}</span>
        {t.source === 'account' && (
          <span title="Saved to your IgniteAI account" className="ml-auto shrink-0 text-[12px] text-content-muted/70">
            <Icon name="cloud" />
          </span>
        )}
      </button>
      <div className={`absolute right-1 top-1/2 -translate-y-1/2 ${active ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'}`}>
        <Menu
          label={`Options for ${t.title}`}
          items={[
            {
              icon: 'pin-angle',
              label: t.pinned ? 'Unpin' : 'Pin',
              onSelect: async () => {
                await pinThread(t, !t.pinned);
                onChanged();
              },
            },
            { icon: 'pencil', label: 'Rename', onSelect: () => setEditing(true) },
            {
              icon: 'box-arrow-up-right',
              label: 'Open in IgniteAI Studio',
              hidden: t.source !== 'account',
              onSelect: async () => void chrome.tabs.create({ url: await studioPageUrl('/chat') }),
            },
            {
              icon: 'trash3',
              label: 'Delete',
              danger: true,
              onSelect: async () => {
                if (confirm(`Delete “${t.title}”?${t.source === 'account' ? ' It is also removed from your IgniteAI account.' : ''}`)) {
                  await removeThread(t);
                  onChanged();
                }
              },
            },
          ]}
          trigger={({ toggle, ref }) => (
            <button
              ref={ref}
              onClick={toggle}
              aria-label={`Options for ${t.title}`}
              className="focus-ignite inline-flex h-6 w-6 items-center justify-center rounded-md text-[14px] text-content-muted hover:bg-content/10 hover:text-content"
            >
              <Icon name="more" />
            </button>
          )}
        />
      </div>
    </li>
  );
}

export function Sidebar({
  threads,
  activeId,
  account,
  sync,
  accountError,
  onNew,
  onOpen,
  onChanged,
  onCollapse,
}: {
  threads: ThreadSummary[];
  activeId: string | null;
  account: AccountState;
  sync: SyncState;
  accountError: string | null;
  onNew: () => void;
  onOpen: (t: ThreadSummary) => void;
  onChanged: () => void;
  onCollapse: () => void;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? threads.filter((t) => t.title.toLowerCase().includes(q)) : threads;
    const out: [string, ThreadSummary[]][] = [];
    const pinned = list.filter((t) => t.pinned);
    if (pinned.length) out.push(['Pinned', pinned]);
    for (const t of list.filter((t) => !t.pinned)) {
      const g = groupOf(t.updatedAt);
      const last = out[out.length - 1];
      if (last && last[0] === g) last[1].push(t);
      else out.push([g, [t]]);
    }
    return out;
  }, [threads, query]);

  return (
    <aside className="relative z-10 flex w-[264px] shrink-0 flex-col border-r border-surface-3 bg-surface-1">
      {/* Brand block, as in IgniteAI Studio's sidebar. */}
      <div className="flex items-center gap-2 px-4 pb-5 pt-4">
        <IgniteMark className="text-[26px] text-ignite" />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold leading-tight text-content">IgniteAI</div>
          <div className="text-[10.5px] leading-tight text-content-muted">Spark intelligence from any page</div>
        </div>
        <IconButton
          icon="search"
          label="Search chats"
          active={searching}
          onClick={() => {
            setSearching((s) => !s);
            setQuery('');
            setTimeout(() => searchRef.current?.focus(), 0);
          }}
        />
        <IconButton icon="layout-sidebar" label="Hide sidebar" onClick={onCollapse} />
      </div>

      <div className="space-y-2 px-3 pb-3">
        <button
          onClick={onNew}
          title={`New chat (${MOD_KEY.trim()}K)`}
          className="accent press focus-ignite flex h-9 w-full items-center justify-center gap-2 rounded-md text-[13.5px] font-medium"
        >
          <Icon name="plus-lg" className="text-[15px]" />
          New chat
        </button>
        {searching && (
          <div className="field flex h-8 items-center gap-2 rounded-lg px-2.5">
            <Icon name="search" className="text-[13px] text-content-muted" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setSearching(false)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="w-full bg-transparent text-[13px] text-content outline-none placeholder:text-content-muted"
            />
          </div>
        )}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto border-t border-surface-3 px-3 pb-3 pt-1" aria-label="Chat history">
        {accountError && <div className="mb-2 rounded-lg bg-ignite/10 px-2.5 py-2 text-[11.5px] text-ignite-light">{accountError}</div>}
        {groups.length === 0 && (
          <div className="px-2.5 py-8 text-[12.5px] leading-relaxed text-content-muted">
            {query
              ? `No chats match “${query}”.`
              : account.signedIn
                ? 'Your chats from this browser and IgniteAI Studio will show up here.'
                : 'Your chats will show up here. Sign in to sync them with IgniteAI Studio.'}
          </div>
        )}
        {groups.map(([label, items]) => (
          <div key={label} className="mt-3 first:mt-1">
            <div className="eyebrow px-3 pb-1.5 text-[10.5px]">{label}</div>
            <ul className="space-y-1">
              {items.map((t) => (
                <ThreadRow key={`${t.source}:${t.id}`} t={t} active={t.id === activeId} onOpen={() => onOpen(t)} onChanged={onChanged} />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex items-center gap-1 border-t border-surface-3 p-2">
        <div className="min-w-0 flex-1">
          <AccountChip account={account} sync={sync} />
        </div>
        <IconButton icon="gear" label="Settings" onClick={() => openSettings()} />
      </div>
    </aside>
  );
}
