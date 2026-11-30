import { useMemo, useState } from 'react';
import { pinThread, removeThread, renameThread } from '@/lib/engine';
import type { AccountState, SyncState, ThreadSummary } from '@/shared/types';
import { AccountChip, openSettings } from '@/ui/components/Account';
import { Logo } from '@/ui/components/Glass';
import { IconButton } from '@/ui/components/controls';

function groupOf(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (d.getTime() >= today.getTime()) return 'Today';
  if (d.getTime() >= today.getTime() - day) return 'Yesterday';
  if (d.getTime() >= today.getTime() - 7 * day) return 'Previous 7 days';
  if (d.getTime() >= today.getTime() - 30 * day) return 'Previous 30 days';
  return 'Older';
}

function ThreadRow({
  t,
  active,
  onOpen,
  onChanged,
}: {
  t: ThreadSummary;
  active: boolean;
  onOpen: () => void;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const commit = async () => {
    setEditing(false);
    if (title.trim() && title !== t.title) {
      await renameThread(t, title.trim());
      onChanged();
    }
  };
  return (
    <li className="group relative">
      {editing ? (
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
          className="focus-ignite glass-chip w-full rounded-xl px-3 py-2 text-[13px] text-content outline-none"
        />
      ) : (
        <button
          onClick={onOpen}
          className={`focus-ignite flex w-full items-center gap-2 rounded-xl px-3 py-2 pr-16 text-left text-[13px] transition-colors ${
            active ? 'nav-active text-content' : 'text-content/80 hover:bg-content/[0.07] hover:text-content'
          }`}
          title={t.title}
        >
          <i
            className={`bi ${t.source === 'account' ? 'bi-cloud' : 'bi-laptop'} shrink-0 text-[11px] text-content-muted`}
            title={t.source === 'account' ? 'Saved to your IgniteAI account' : 'Saved on this device'}
            aria-hidden="true"
          />
          {t.pinned && <i className="bi bi-pin-angle-fill shrink-0 text-[10px] text-ignite-light" aria-hidden="true" />}
          <span className="truncate">{t.title}</span>
        </button>
      )}
      {!editing && (
        <div className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 group-focus-within:flex group-hover:flex">
          {[
            { icon: t.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle', label: t.pinned ? 'Unpin' : 'Pin', run: async () => pinThread(t, !t.pinned) },
            { icon: 'bi-pencil', label: 'Rename', run: async () => setEditing(true) },
            {
              icon: 'bi-trash3',
              label: 'Delete',
              run: async () => {
                if (confirm(`Delete “${t.title}”?${t.source === 'account' ? ' It is removed from your IgniteAI account too.' : ''}`)) {
                  await removeThread(t);
                }
              },
            },
          ].map((a) => (
            <button
              key={a.label}
              aria-label={a.label}
              title={a.label}
              onClick={(e) => {
                e.stopPropagation();
                void a.run().then(onChanged);
              }}
              className="focus-ignite inline-flex h-6 w-6 items-center justify-center rounded-md text-[11.5px] text-content-muted hover:bg-content/10 hover:text-content"
            >
              <i className={`bi ${a.icon}`} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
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
    <aside className="glass relative z-10 m-3 mr-0 flex w-[272px] shrink-0 flex-col rounded-[26px]">
      <div className="relative z-[2] flex min-h-0 flex-1 flex-col p-3">
        <div className="flex items-center gap-2.5 px-1.5 pb-3 pt-1">
          <Logo size={30} />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold leading-tight tracking-[-0.01em] text-content">IgniteAI</div>
            <div className="text-[11px] text-content-muted">Browser</div>
          </div>
          <IconButton icon="bi-layout-sidebar" label="Hide sidebar" onClick={onCollapse} />
        </div>

        <button
          onClick={onNew}
          className="liquid-press focus-ignite glass-ember mb-3 flex h-10 items-center justify-center gap-2 rounded-2xl text-[13.5px] font-semibold"
        >
          <i className="bi bi-plus-lg" aria-hidden="true" /> New chat
        </button>

        <div className="relative mb-2">
          <i className="bi bi-search pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-content-muted" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            aria-label="Search chats"
            className="focus-ignite glass-chip h-9 w-full rounded-xl pl-8 pr-3 text-[12.5px] text-content outline-none placeholder:text-content-muted"
          />
        </div>

        <nav className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2" aria-label="Chat history">
          {accountError && (
            <div className="mb-2 rounded-xl bg-ignite/10 px-3 py-2 text-[11.5px] text-ignite-light">{accountError}</div>
          )}
          {groups.length === 0 && (
            <div className="px-3 py-8 text-center text-[12.5px] text-content-muted">
              {query ? `No chats match “${query}”.` : 'Your chats will appear here.'}
            </div>
          )}
          {groups.map(([label, items]) => (
            <div key={label} className="mb-3">
              <div className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-content-muted">{label}</div>
              <ul className="space-y-0.5">
                {items.map((t) => (
                  <ThreadRow
                    key={`${t.source}:${t.id}`}
                    t={t}
                    active={t.id === activeId}
                    onOpen={() => onOpen(t)}
                    onChanged={onChanged}
                  />
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="flex items-end gap-1.5 pt-2">
          <div className="min-w-0 flex-1">
            <AccountChip account={account} sync={sync} />
          </div>
          <IconButton icon="bi-gear" label="Settings" onClick={() => openSettings()} className="mb-1" />
        </div>
      </div>
    </aside>
  );
}
