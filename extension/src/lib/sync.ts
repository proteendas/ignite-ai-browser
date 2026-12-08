import { PROVIDER_BY_ID, isProviderId } from '@/shared/providers';
import type { AgentToolName, ProviderId, Settings, SyncState, Tone } from '@/shared/types';
import { getAccount, getSettings, getSyncState, setSyncState, writeSettings, type SettingsPatch } from './storage';
import { listKeyPreviews, previewKey, removeProviderKey, setProviderKey } from './secrets';
import * as studio from './studio';

/**
 * Two-way sync between browser settings and the IgniteAI Studio account's
 * preferences (GET/PUT /api/preferences).
 *
 * | Browser setting                 | Studio preference                 |
 * | ------------------------------- | --------------------------------- |
 * | theme                           | theme                             |
 * | tone                            | defaultTone                       |
 * | connectionType                  | connectionType                    |
 * | defaultProvider                 | defaultProvider (studio ids only) |
 * | providers[defaultProvider].model| defaultModel                      |
 * | agent.autoApprove.<tool>        | autoApprove["browser.<tool>"]     |
 *
 * The studio stores autoApprove as an arbitrary tool → boolean map, so browser
 * agent tools ride along under a `browser.` prefix without colliding with the
 * studio's own agent tools. Pull is account-wins (signing in on a new machine
 * adopts the account's setup); every local edit to a synced field is pushed.
 */

const BROWSER_TOOL_PREFIX = 'browser.';
const TONES: Tone[] = ['professional', 'casual', 'technical', 'persuasive', 'formal', 'playful'];

const SYNCED_KEYS = new Set<keyof Settings>([
  'theme',
  'tone',
  'connectionType',
  'defaultProvider',
  'providers',
  'agent',
]);

function fromStudio(prefs: studio.StudioPreferences, current: Settings): SettingsPatch {
  const patch: SettingsPatch = {};
  if (prefs.theme === 'dark' || prefs.theme === 'light' || prefs.theme === 'system') patch.theme = prefs.theme;
  if (TONES.includes(prefs.defaultTone as Tone)) patch.tone = prefs.defaultTone as Tone;
  if (prefs.connectionType) patch.connectionType = prefs.connectionType;

  if (prefs.defaultProvider === null) {
    // Only adopt "auto" if the browser's choice is one the studio knows about —
    // a browser-only runtime (LM Studio, custom) is never overwritten.
    if (!current.defaultProvider || PROVIDER_BY_ID[current.defaultProvider].inStudio) {
      patch.defaultProvider = null;
    }
  } else if (isProviderId(prefs.defaultProvider)) {
    patch.defaultProvider = prefs.defaultProvider;
    if (prefs.defaultModel) {
      patch.providers = { [prefs.defaultProvider]: { model: prefs.defaultModel } };
    }
  }

  const autoApprove: Partial<Record<AgentToolName, boolean>> = {};
  for (const [key, value] of Object.entries(prefs.autoApprove ?? {})) {
    if (key.startsWith(BROWSER_TOOL_PREFIX)) {
      autoApprove[key.slice(BROWSER_TOOL_PREFIX.length) as AgentToolName] = value;
    }
  }
  if (Object.keys(autoApprove).length) patch.agent = { autoApprove };
  return patch;
}

async function toStudio(settings: Settings): Promise<Partial<studio.StudioPreferences>> {
  const out: Partial<studio.StudioPreferences> = {
    theme: settings.theme,
    defaultTone: settings.tone,
    connectionType: settings.connectionType,
  };
  const dp = settings.defaultProvider;
  if (dp === null) {
    out.defaultProvider = null;
  } else if (PROVIDER_BY_ID[dp].inStudio) {
    out.defaultProvider = dp;
    out.defaultModel = settings.providers[dp]?.model || null;
  }
  // PUT replaces the whole autoApprove map, so merge with the studio's own
  // (non-browser) entries instead of clobbering them.
  const remote = await studio.getPreferences();
  const merged: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(remote.autoApprove ?? {})) {
    if (!k.startsWith(BROWSER_TOOL_PREFIX)) merged[k] = v;
  }
  for (const [tool, v] of Object.entries(settings.agent.autoApprove)) {
    if (typeof v === 'boolean') merged[`${BROWSER_TOOL_PREFIX}${tool}`] = v;
  }
  out.autoApprove = merged;
  return out;
}

/** Account → browser. */
export async function pullFromAccount(): Promise<void> {
  const account = await getAccount();
  if (!account.signedIn) return;
  try {
    const [prefs, keys] = await Promise.all([studio.getPreferences(), studio.listAccountKeys()]);
    await writeSettings(fromStudio(prefs, await getSettings()));
    const keyImport = await importAccountKeys();
    await setSyncState({
      lastSyncAt: Date.now(),
      lastError: null,
      accountKeys: keys.map(({ provider, keyPreview }) => ({ provider, keyPreview })),
      keyImport,
    });
  } catch (err) {
    await setSyncState({ lastError: err instanceof Error ? err.message : 'Sync failed.' });
  }
}

/**
 * Copies the account's provider keys into this browser (encrypted at rest, see
 * secrets.ts), so every provider configured in IgniteAI Studio works here
 * directly — model discovery, the agent, and chats without the studio round trip.
 * A key the user typed into this browser always wins over the account's.
 */
async function importAccountKeys(): Promise<SyncState['keyImport']> {
  let remote: { provider: string; apiKey: string }[] | null;
  try {
    remote = await studio.exportAccountKeys();
  } catch {
    return 'error';
  }
  if (remote === null) return 'unsupported';
  const { importedKeys } = await getSyncState();
  const local = await listKeyPreviews();
  const next: Partial<Record<string, string>> = {};
  for (const { provider, apiKey } of remote) {
    if (!isProviderId(provider) || !apiKey) continue;
    const typedHere = local[provider] && !importedKeys[provider];
    if (typedHere) continue;
    const preview = previewKey(apiKey);
    if (local[provider] !== preview || !importedKeys[provider]) await setProviderKey(provider, apiKey);
    next[provider] = preview;
  }
  // Keys deleted from the account disappear here too.
  for (const provider of Object.keys(importedKeys)) {
    if (!next[provider] && isProviderId(provider)) await removeProviderKey(provider);
  }
  await setSyncState({ importedKeys: next });
  return 'ok';
}

/** A key typed or removed in this browser is the user's own from now on. */
export async function markKeyLocal(provider: ProviderId): Promise<void> {
  const { importedKeys } = await getSyncState();
  if (!(provider in importedKeys)) return;
  const next = { ...importedKeys };
  delete next[provider];
  await setSyncState({ importedKeys: next });
}

/** Signs out and removes the keys that came from the account. */
export async function signOutEverywhere(): Promise<void> {
  const { importedKeys } = await getSyncState();
  try {
    await studio.signOut();
  } finally {
    for (const provider of Object.keys(importedKeys)) if (isProviderId(provider)) await removeProviderKey(provider);
    await setSyncState({ importedKeys: {}, accountKeys: [], keyImport: null });
  }
}

/** Browser → account. */
export async function pushToAccount(): Promise<void> {
  const account = await getAccount();
  if (!account.signedIn) return;
  try {
    await studio.putPreferences(await toStudio(await getSettings()));
    await setSyncState({ lastSyncAt: Date.now(), lastError: null });
  } catch (err) {
    await setSyncState({ lastError: err instanceof Error ? err.message : 'Sync failed.' });
  }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * The one way UI code changes settings: writes locally, then (debounced)
 * pushes to the account if a synced field changed.
 */
export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const next = await writeSettings(patch);
  const touchesSynced = Object.keys(patch).some((k) => SYNCED_KEYS.has(k as keyof Settings));
  if (touchesSynced) {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void pushToAccount(), 700);
  }
  return next;
}

/** Full round trip used by "Sync now" and after sign-in. */
export async function syncNow(): Promise<void> {
  const account = await studio.refreshAccount();
  if (account.signedIn) await pullFromAccount();
}
