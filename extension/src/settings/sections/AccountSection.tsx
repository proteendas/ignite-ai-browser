import { useState } from 'react';
import * as studio from '@/lib/studio';
import { syncNow, updateSettings, signOutEverywhere } from '@/lib/sync';
import type { AccountState, Settings, SyncState } from '@/shared/types';
import { Avatar } from '@/ui/components/Account';
import { Spinner } from '@/ui/components/Glass';
import { Button, Field, inputClass } from '@/ui/components/controls';
import { relativeTime } from '@/ui/hooks';
import { Card, SectionHeader } from '../ui';
import { Icon } from '@/ui/icons';

const SYNCED = [
  { icon: 'chat-left-text', label: 'Chat history', detail: 'Chats answered by your account appear here and in Studio’s Chat page.' },
  { icon: 'sliders', label: 'AI preferences', detail: 'Default provider & model, connection type (cloud / local / auto), tone.' },
  { icon: 'key', label: 'API keys', detail: 'Keys saved in your account are added to this browser automatically (encrypted on this device).' },
  { icon: 'shield-check', label: 'Agent approvals', detail: 'Which assistant actions run without asking.' },
  { icon: 'circle-half', label: 'Theme', detail: 'Light, dark or system.' },
];

export function AccountSection({ settings, account, sync }: { settings: Settings; account: AccountState; sync: SyncState }) {
  const [tab, setTab] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState(settings.studioUrl);
  const [serverSaved, setServerSaved] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (tab === 'signin') await studio.signInWithPassword(email, password);
      else await studio.register(email, password, name);
      setPassword('');
      await syncNow();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveServer = async () => {
    const url = studio.normalizeStudioUrl(server);
    if (!url) return;
    await updateSettings({ studioUrl: url });
    setServer(url);
    setServerSaved(true);
    setTimeout(() => setServerSaved(false), 1600);
    await studio.refreshAccount();
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Account"
        subtitle="Sign in with your IgniteAI Studio account to sync your chats, AI configuration and preferences."
      />

      {account.signedIn ? (
        <Card>
          <div className="flex flex-wrap items-center gap-4">
            <Avatar account={account} size={52} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold text-content">{account.user?.name || account.user?.email}</div>
              <div className="truncate text-[13px] text-content-muted">{account.user?.email}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[12px] text-content-muted">
                <span className={`h-1.5 w-1.5 rounded-full ${sync.lastError ? 'bg-ignite' : 'bg-success'}`} />
                {sync.lastError
                  ? sync.lastError
                  : sync.lastSyncAt
                    ? `Last synced ${relativeTime(new Date(sync.lastSyncAt).toISOString())}`
                    : 'Connected'}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                icon={busy ? undefined : 'arrow-repeat'}
                onClick={async () => {
                  setBusy(true);
                  await syncNow();
                  setBusy(false);
                }}
              >
                {busy && <Spinner />} Sync now
              </Button>
              <Button icon="box-arrow-up-right" onClick={async () => void chrome.tabs.create({ url: await studio.studioPageUrl() })}>
                Open Studio
              </Button>
              <Button variant="danger" icon="box-arrow-left" onClick={() => void signOutEverywhere()}>
                Sign out
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <Card>
          <div className="mb-4 inline-grid grid-cols-2 rounded-[10px] bg-content/[0.05] p-0.5">
            {(['signin', 'register'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`focus-ignite rounded-lg px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
                  tab === t ? 'bg-surface-1 text-content shadow-[0_0_0_1px_rgb(var(--c-line)/0.08),0_1px_2px_rgb(0_0_0/0.12)]' : 'text-content-muted hover:text-content'
                }`}
              >
                {t === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>
          <form
            className="grid gap-3.5 sm:max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {tab === 'register' && (
              <Field label="Name" htmlFor="acc-name">
                <input id="acc-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </Field>
            )}
            <Field label="Email" htmlFor="acc-email">
              <input
                id="acc-email"
                type="email"
                required
                className={inputClass}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </Field>
            <Field label="Password" htmlFor="acc-password" hint={tab === 'register' ? 'At least 8 characters.' : undefined}>
              <input
                id="acc-password"
                type="password"
                required
                minLength={tab === 'register' ? 8 : undefined}
                className={inputClass}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
              />
            </Field>
            {error && (
              <div className="rounded-xl bg-ignite/10 px-3 py-2 text-[12.5px] text-ignite-light" role="alert">
                {error}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy && <Spinner />} {tab === 'signin' ? 'Sign in' : 'Create account'}
              </Button>
              <Button
                type="button"
                icon="globe2"
                onClick={async () => void chrome.tabs.create({ url: await studio.webLoginUrl() })}
              >
                Continue on the web
              </Button>
            </div>
            <p className="text-[11.5px] leading-relaxed text-content-muted">
              “Continue on the web” opens IgniteAI Studio’s sign-in page — use it for Google or GitHub accounts. This
              browser signs in automatically once you’re done.
            </p>
          </form>
        </Card>
      )}

      <Card title="What syncs">
        <ul className="grid gap-3 sm:grid-cols-2">
          {SYNCED.map((s) => (
            <li key={s.label} className="flex gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-content/[0.06] text-content-muted">
                <Icon name={s.icon} />
              </span>
              <span>
                <span className="block text-[13px] font-semibold text-content">{s.label}</span>
                <span className="block text-[12px] leading-relaxed text-content-muted">{s.detail}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[11.5px] text-content-muted">
          Keys you add only in this browser stay on this device, encrypted. Chats answered by a local model or a
          browser-held key are saved on this device.
        </p>
      </Card>

      <Card title="IgniteAI Studio server">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveServer();
          }}
        >
          <div className="min-w-[260px] flex-1">
            <Field label="Server URL" htmlFor="acc-server" hint="Self-hosting IgniteAI Studio? Point the browser at your deployment.">
              <input id="acc-server" className={inputClass} value={server} onChange={(e) => setServer(e.target.value)} spellCheck={false} />
            </Field>
          </div>
          <Button type="submit" className="mb-[22px]">
            {serverSaved ? 'Saved' : 'Save'}
          </Button>
        </form>
        {account.error && <p className="mt-2 text-[12px] text-ignite-light">{account.error}</p>}
      </Card>
    </div>
  );
}
