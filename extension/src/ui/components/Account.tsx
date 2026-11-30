import { useEffect, useRef, useState } from 'react';
import { signOut, studioPageUrl } from '@/lib/studio';
import { syncNow } from '@/lib/sync';
import type { AccountState, SyncState } from '@/shared/types';
import { relativeTime } from '../hooks';
import { Spinner } from './Glass';

export function initials(account: AccountState): string {
  const src = account.user?.name || account.user?.email || '?';
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function Avatar({ account, size = 32 }: { account: AccountState; size?: number }) {
  if (account.user?.image) {
    return <img src={account.user.image} alt="" width={size} height={size} className="rounded-full object-cover" />;
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: 'linear-gradient(145deg, #ff4d4d, #b30f0f)',
      }}
    >
      {initials(account)}
    </span>
  );
}

export function openSettings(section = ''): void {
  const url = chrome.runtime.getURL(`settings.html${section ? `#${section}` : ''}`);
  void chrome.tabs.create({ url });
}

/** Account chip with a glass popover: sync status, sync now, studio link, sign out. */
export function AccountChip({ account, sync, compact = false }: { account: AccountState; sync: SyncState; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!account.signedIn) {
    return (
      <button
        onClick={() => openSettings('account')}
        className="liquid-press focus-ignite glass-chip flex w-full items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left"
      >
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ignite/15 text-ignite-light">
          <i className="bi bi-person-circle" aria-hidden="true" />
        </span>
        {!compact && (
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-content">Sign in</span>
            <span className="block truncate text-[11.5px] text-content-muted">Sync with IgniteAI Studio</span>
          </span>
        )}
      </button>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="liquid-press focus-ignite glass-chip flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left"
      >
        <Avatar account={account} />
        {!compact && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-content">{account.user?.name || account.user?.email}</span>
            <span className="flex items-center gap-1 text-[11px] text-content-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${sync.lastError ? 'bg-ignite' : 'bg-success'}`} />
              {sync.lastError ? 'Sync issue' : sync.lastSyncAt ? `Synced ${relativeTime(new Date(sync.lastSyncAt).toISOString())}` : 'Synced'}
            </span>
          </span>
        )}
        {!compact && <i className="bi bi-chevron-expand text-[12px] text-content-muted" aria-hidden="true" />}
      </button>
      {open && (
        <div className="glass absolute bottom-[calc(100%+8px)] left-0 z-50 w-64 animate-fade-up rounded-2xl p-1.5">
          <div className="relative z-[2]">
            <div className="px-3 pb-2 pt-2">
              <div className="truncate text-[13px] font-semibold text-content">{account.user?.name || 'IgniteAI account'}</div>
              <div className="truncate text-[11.5px] text-content-muted">{account.user?.email}</div>
              {sync.lastError && <div className="mt-1.5 text-[11.5px] text-ignite-light">{sync.lastError}</div>}
            </div>
            <div className="my-1 h-px bg-content/10" />
            {[
              {
                icon: busy ? '' : 'bi-arrow-repeat',
                label: 'Sync now',
                run: async () => {
                  setBusy(true);
                  await syncNow();
                  setBusy(false);
                },
              },
              { icon: 'bi-box-arrow-up-right', label: 'Open IgniteAI Studio', run: async () => void chrome.tabs.create({ url: await studioPageUrl() }) },
              { icon: 'bi-gear', label: 'Settings', run: async () => openSettings('account') },
              { icon: 'bi-box-arrow-left', label: 'Sign out', run: async () => signOut() },
            ].map((item) => (
              <button
                key={item.label}
                onClick={() => void item.run()}
                className="focus-ignite flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-content hover:bg-content/[0.08]"
              >
                {item.icon ? <i className={`bi ${item.icon} text-content-muted`} aria-hidden="true" /> : <Spinner className="text-content-muted" />}
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
