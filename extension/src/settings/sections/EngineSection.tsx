import { useEffect, useState } from 'react';
import { complete, isReachable, listModels, runtimeFor } from '@/lib/llm';
import { removeProviderKey, setProviderKey } from '@/lib/secrets';
import * as studio from '@/lib/studio';
import { markKeyLocal, pullFromAccount, updateSettings } from '@/lib/sync';
import { PROVIDERS, type ProviderInfo } from '@/shared/providers';
import type { AccountState, ConnectionType, EngineChoice, ProviderConfig, ProviderId, Settings, SyncState } from '@/shared/types';
import { engineOptions } from '@/ui/components/Composer';
import { Spinner } from '@/ui/components/Glass';
import { Button, Field, Select, inputClass } from '@/ui/components/controls';
import { Card, Row, Segment, SectionHeader } from '../ui';
import { Icon } from '@/ui/icons';

const FIELD_LABEL: Record<NonNullable<ProviderInfo['fields']>[number], { label: string; placeholder: string }> = {
  baseUrl: { label: 'Base URL', placeholder: 'http://localhost:11434/v1' },
  accountId: { label: 'Cloudflare account ID', placeholder: 'a1b2c3…' },
  endpoint: { label: 'Endpoint', placeholder: 'https://my-resource.openai.azure.com' },
  deployment: { label: 'Deployment name', placeholder: 'gpt-4o-mini' },
  apiVersion: { label: 'API version', placeholder: '2024-10-21' },
};

function ProviderCard({
  p,
  settings,
  account,
  keyPreview,
  accountKey,
  imported,
}: {
  p: ProviderInfo;
  settings: Settings;
  account: AccountState;
  keyPreview?: string;
  accountKey?: string;
  /** The stored key came from the IgniteAI account. */
  imported?: boolean;
}) {
  const cfg: ProviderConfig = settings.providers[p.id] ?? {};
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [toAccount, setToAccount] = useState(account.signedIn && p.inStudio);
  const [fields, setFields] = useState<ProviderConfig>(cfg);
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<{ tone: 'ok' | 'err' | 'busy'; text: string } | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const configured = p.kind === 'local' ? reachable === true : Boolean(keyPreview);

  useEffect(() => setFields(settings.providers[p.id] ?? {}), [settings.providers, p.id]);
  useEffect(() => {
    if (p.kind === 'local' && (p.id !== 'custom' || cfg.baseUrl)) void isReachable(p.id, settings).then(setReachable);
  }, [p, cfg.baseUrl, settings]);

  const loadModels = async (force = false) => {
    try {
      setModels(await listModels(p.id, settings, force));
    } catch (err) {
      setStatus({ tone: 'err', text: err instanceof Error ? err.message : 'Could not list models.' });
    }
  };
  useEffect(() => {
    if (open && configured) void loadModels();
  }, [open, configured]); // loadModels reads the latest settings each call

  const saveFields = async () => {
    await updateSettings({ providers: { [p.id]: fields } });
  };

  const saveKey = async () => {
    if (!key.trim()) return;
    setStatus({ tone: 'busy', text: 'Saving…' });
    try {
      await setProviderKey(p.id, key);
      await markKeyLocal(p.id);
      if (toAccount && account.signedIn && p.inStudio) {
        await studio.saveAccountKey(p.id, key);
        await pullFromAccount();
      }
      setKey('');
      setStatus({ tone: 'ok', text: toAccount && account.signedIn ? 'Saved here and to your account.' : 'Saved (encrypted, this device).' });
      void loadModels(true);
    } catch (err) {
      setStatus({ tone: 'err', text: err instanceof Error ? err.message : 'Could not save key.' });
    }
  };

  const test = async () => {
    setStatus({ tone: 'busy', text: 'Testing…' });
    const t0 = performance.now();
    try {
      const rt = await runtimeFor(p.id, settings);
      if (!rt) throw new Error('Not configured yet.');
      const out = await complete(rt, [{ role: 'user', content: 'Reply with the single word: ready' }], {
        maxTokens: 8,
        signal: AbortSignal.timeout(30_000),
      });
      setStatus({ tone: 'ok', text: `${rt.model || 'Deployment'} answered “${out.trim().slice(0, 24)}” in ${Math.round(performance.now() - t0)} ms.` });
    } catch (err) {
      setStatus({ tone: 'err', text: err instanceof Error ? err.message : 'Test failed.' });
    }
  };

  return (
    <div className={`rounded-2xl transition-colors ${open ? 'bg-content/[0.05]' : 'hover:bg-content/[0.03]'}`}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="focus-ignite flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left">
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            configured ? 'bg-content/[0.08] text-content' : 'bg-content/[0.05] text-content-muted'
          }`}
        >
          <Icon name={p.kind === 'local' ? 'pc-display' : 'cloud'} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[13.5px] font-medium text-content">
            {p.label}
            {settings.defaultProvider === p.id && <span className="rounded-md bg-content/[0.08] px-1.5 py-px text-[10.5px] font-medium text-content-muted">Default</span>}
          </span>
          <span className="block truncate text-[12px] text-content-muted">
            {p.kind === 'local'
              ? reachable === null
                ? p.note
                : reachable
                  ? `Running · ${cfg.model || 'auto model'}`
                  : 'Not running'
              : keyPreview
                ? `${imported ? 'From your account' : 'Key'} ${keyPreview}${cfg.model ? ` · ${cfg.model}` : ''}`
                : accountKey
                  ? `Account key ${accountKey} · used through IgniteAI Studio`
                  : p.note ?? 'Not configured'}
          </span>
        </span>
        <span className={`h-2 w-2 rounded-full ${configured ? 'bg-success' : 'bg-content/20'}`} aria-hidden="true" />
        <Icon name="chevron-down" className={`text-[14px] text-content-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="grid gap-4 px-3.5 pb-4 pt-1 sm:pl-[60px]">
          {p.needsKey || p.id === 'custom' ? (
            <div className="grid gap-2">
              <Field
                label={p.id === 'custom' ? 'API key (optional)' : 'API key'}
                htmlFor={`key-${p.id}`}
                hint={
                  p.keyUrl ? (
                    <>
                      Get one at{' '}
                      <a className="text-ignite-light underline" href={p.keyUrl} target="_blank" rel="noreferrer">
                        {new URL(p.keyUrl).hostname}
                      </a>
                      . Stored encrypted; only ever sent to {p.label}.
                    </>
                  ) : (
                    'Stored encrypted; only ever sent to this endpoint.'
                  )
                }
              >
                <div className="flex gap-2">
                  <input
                    id={`key-${p.id}`}
                    type="password"
                    className={inputClass}
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder={keyPreview ? `Replace ${keyPreview}` : 'Paste key'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <Button onClick={() => void saveKey()} disabled={!key.trim()}>
                    Save
                  </Button>
                  {keyPreview && (
                    <Button
                      variant="ghost"
                      icon="trash3"
                      aria-label="Remove key"
                      onClick={() => void removeProviderKey(p.id).then(() => markKeyLocal(p.id))}
                    />
                  )}
                </div>
              </Field>
              {account.signedIn && p.inStudio && (
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-content-muted">
                  <input type="checkbox" checked={toAccount} onChange={(e) => setToAccount(e.target.checked)} className="accent-[rgb(var(--c-ignite))]" />
                  Also save to my IgniteAI account (encrypted server-side, usable from any device)
                </label>
              )}
            </div>
          ) : null}

          {p.fields?.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {p.fields.map((f) => (
                <Field key={f} label={FIELD_LABEL[f].label} htmlFor={`${p.id}-${f}`}>
                  <input
                    id={`${p.id}-${f}`}
                    className={inputClass}
                    value={fields[f] ?? ''}
                    placeholder={f === 'baseUrl' && p.baseUrl ? p.baseUrl : FIELD_LABEL[f].placeholder}
                    onChange={(e) => setFields({ ...fields, [f]: e.target.value })}
                    onBlur={() => void saveFields()}
                    spellCheck={false}
                  />
                </Field>
              ))}
            </div>
          ) : null}

          {p.id !== 'azure-openai' && (
            <Field label="Model" hint="Leave on Auto to pick the best model your key can use — discovered from the provider, like IgniteAI Studio does.">
              <div className="flex gap-2">
                <Select
                  label={`${p.label} model`}
                  value={cfg.model ?? ''}
                  options={[{ value: '', label: 'Auto (discover)' }, ...models.map((m) => ({ value: m, label: m }))]}
                  onChange={(m) => void updateSettings({ providers: { [p.id]: { model: m } } })}
                  className="min-w-0 flex-1"
                />
                <Button variant="ghost" icon="arrow-clockwise" aria-label="Refresh models" onClick={() => void loadModels(true)} />
              </div>
            </Field>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon="lightning-charge" onClick={() => void test()}>
              Test
            </Button>
            {settings.defaultProvider !== p.id && (
              <Button size="sm" variant="ghost" onClick={() => void updateSettings({ defaultProvider: p.id })}>
                Make default
              </Button>
            )}
            {status && (
              <span className={`flex items-center gap-1.5 text-[12px] ${status.tone === 'err' ? 'text-ignite-light' : status.tone === 'ok' ? 'text-success' : 'text-content-muted'}`}>
                {status.tone === 'busy' && <Spinner />}
                {status.text}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function EngineSection({
  settings,
  account,
  sync,
  keys,
}: {
  settings: Settings;
  account: AccountState;
  sync: SyncState;
  keys: Partial<Record<ProviderId, string>>;
}) {
  const accountKeys = Object.fromEntries(sync.accountKeys.map((k) => [k.provider, k.keyPreview]));
  return (
    <div className="space-y-5">
      <SectionHeader
        title="AI engine"
        subtitle="Use your IgniteAI account, any cloud provider with your own key, or a model running on this computer — the same providers IgniteAI Studio supports."
      />
      <Card>
        <Row label="Answer with" description="Auto uses your IgniteAI account when signed in, otherwise the best configured model below.">
          <Select<EngineChoice>
            label="Default engine"
            value={settings.engine}
            options={engineOptions(settings, account, keys)}
            onChange={(engine) => void updateSettings({ engine })}
            className="w-60"
          />
        </Row>
        <Row
          label="Connection type"
          description="Same as IgniteAI Studio: Local uses only on-device models, Cloud only API providers, Auto prefers local and falls back to cloud. Synced."
        >
          <Segment<ConnectionType>
            label="Connection type"
            value={settings.connectionType}
            onChange={(connectionType) => void updateSettings({ connectionType })}
            options={[
              { value: 'auto', label: 'Auto', icon: 'shuffle' },
              { value: 'local', label: 'Local', icon: 'pc-display' },
              { value: 'cloud', label: 'Cloud', icon: 'cloud' },
            ]}
          />
        </Row>
        <Row label="Preferred provider" description="Tried first; others are used as fallbacks in IgniteAI Studio’s priority order. Synced.">
          <Select<string>
            label="Preferred provider"
            value={settings.defaultProvider ?? ''}
            options={[{ value: '', label: 'Automatic' }, ...PROVIDERS.map((p) => ({ value: p.id, label: p.label }))]}
            onChange={(v) => void updateSettings({ defaultProvider: (v || null) as ProviderId | null })}
            className="w-60"
          />
        </Row>
      </Card>

      <Card title="Local models" action={<span className="text-[11.5px] text-content-muted">Private · offline · free</span>}>
        <div className="-mx-2 space-y-1">
          {PROVIDERS.filter((p) => p.kind === 'local').map((p) => (
            <ProviderCard key={p.id} p={p} settings={settings} account={account} />
          ))}
        </div>
      </Card>

      {account.signedIn && sync.keyImport === 'unsupported' && (
        <div className="rounded-2xl bg-content/[0.05] px-4 py-3 text-[12.5px] leading-relaxed text-content-muted">
          Your IgniteAI Studio doesn’t share account keys with the browser yet (it needs the <code>/api/keys/export</code> update). Until
          then, account keys are used through the IgniteAI engine, and keys you add here work directly.
        </div>
      )}
      <Card
        title="Cloud providers"
        action={<span className="text-[11.5px] text-content-muted">{account.signedIn ? 'Your account keys sync here' : 'Bring your own key'}</span>}
      >
        <div className="-mx-2 space-y-1">
          {PROVIDERS.filter((p) => p.kind === 'cloud').map((p) => (
            <ProviderCard
              key={p.id}
              p={p}
              settings={settings}
              account={account}
              keyPreview={keys[p.id]}
              accountKey={accountKeys[p.id]}
              imported={Boolean(sync.importedKeys[p.id]) && sync.importedKeys[p.id] === keys[p.id]}
            />
          ))}
        </div>
      </Card>
    </div>
  );
}
