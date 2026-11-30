import { DEFAULT_ACCOUNT, DEFAULT_SETTINGS, DEFAULT_SYNC, STORAGE_KEYS } from '@/shared/defaults';
import type { AccountState, Settings, SyncState } from '@/shared/types';

/**
 * Typed wrappers over chrome.storage.local. Every extension context shares
 * this store and receives chrome.storage.onChanged, so a change made in
 * Settings re-renders the new tab and side panel with no extra messaging.
 */

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type SettingsPatch = DeepPartial<Settings>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch === undefined ? base : patch) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

export async function getSettings(): Promise<Settings> {
  const raw = (await chrome.storage.local.get(STORAGE_KEYS.settings))[STORAGE_KEYS.settings];
  return deepMerge(DEFAULT_SETTINGS, raw);
}

/** Writes a patch locally. UI code should go through sync.updateSettings() so synced fields reach the studio. */
export async function writeSettings(patch: SettingsPatch): Promise<Settings> {
  const next = deepMerge(await getSettings(), patch);
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export async function getAccount(): Promise<AccountState> {
  const raw = (await chrome.storage.local.get(STORAGE_KEYS.account))[STORAGE_KEYS.account];
  return { ...DEFAULT_ACCOUNT, ...(raw as Partial<AccountState> | undefined) };
}

export async function setAccount(state: AccountState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.account]: state });
}

export async function getSyncState(): Promise<SyncState> {
  const raw = (await chrome.storage.local.get(STORAGE_KEYS.sync))[STORAGE_KEYS.sync];
  return { ...DEFAULT_SYNC, ...(raw as Partial<SyncState> | undefined) };
}

export async function setSyncState(patch: Partial<SyncState>): Promise<void> {
  const next = { ...(await getSyncState()), ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.sync]: next });
}

/** Subscribe to one storage key; returns an unsubscribe function. */
export function onStorageKey<T>(key: string, cb: (value: T) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && key in changes) cb(changes[key].newValue as T);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export { deepMerge };
