import { useState } from 'react';
import { studioPageUrl } from '@/lib/studio';
import { signOutEverywhere, syncNow } from '@/lib/sync';
import type { AccountState, SyncState } from '@/shared/types';
import { Icon } from '@/ui/icons';
import { relativeTime } from '../hooks';
import { Menu } from './controls';

export function initials(account: AccountState): string {
  const src = account.user?.name || account.user?.email || '?';
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function Avatar({ account, size = 28 }: { account: AccountState; size?: number }) {
  if (account.user?.image) {
    return <img src={account.user.image} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" />;
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ignite font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {initials(account)}
    </span>
  );
}

export function openSettings(section = ''): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`settings.html${section ? `#${section}` : ''}`) });
}

function syncLabel(sync: SyncState): string {
  if (sync.lastError) return 'Sync issue';
  return sync.lastSyncAt ? `Synced ${relativeTime(new Date(sync.lastSyncAt).toISOString())}` : 'Synced';
}

/** Account row with a menu: sync status, sync now, open studio, settings, sign out. */
export function AccountChip({ account, sync }: { account: AccountState; sync: SyncState }) {
  const [busy, setBusy] = useState(false);

  if (!account.signedIn) {
    return (
      <button
        onClick={() => openSettings('account')}
        className="press focus-ignite flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left hover:bg-content/[0.05]"
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-content/[0.08] text-[15px] text-content-muted">
          <Icon name="person-circle" />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-content">Sign in</span>
          <span className="block truncate text-[11.5px] text-content-muted">Sync with IgniteAI Studio</span>
        </span>
      </button>
    );
  }

  return (
    <Menu
      label="Account"
      align="start"
      items={[
        {
          icon: busy ? 'spinner' : 'arrow-repeat',
          label: 'Sync now',
          onSelect: async () => {
            setBusy(true);
            await syncNow();
            setBusy(false);
          },
        },
        { icon: 'box-arrow-up-right', label: 'Open IgniteAI Studio', onSelect: async () => void chrome.tabs.create({ url: await studioPageUrl() }) },
        { icon: 'gear', label: 'Account settings', onSelect: () => openSettings('account') },
        { icon: 'box-arrow-left', label: 'Sign out', danger: true, onSelect: () => signOutEverywhere() },
      ]}
      trigger={({ toggle, ref, open }) => (
        <button
          ref={ref}
          onClick={toggle}
          aria-expanded={open}
          className="press focus-ignite flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left hover:bg-content/[0.05]"
        >
          <Avatar account={account} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-content">{account.user?.name || account.user?.email}</span>
            <span className="flex items-center gap-1.5 text-[11.5px] text-content-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${sync.lastError ? 'bg-ignite' : 'bg-success'}`} />
              {syncLabel(sync)}
            </span>
          </span>
          <Icon name="chevron-expand" className="text-[13px] text-content-muted" />
        </button>
      )}
    />
  );
}
