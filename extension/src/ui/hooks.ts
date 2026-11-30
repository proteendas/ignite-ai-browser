import { useEffect, useState } from 'react';
import { DEFAULT_ACCOUNT, DEFAULT_SETTINGS, DEFAULT_SYNC, STORAGE_KEYS } from '@/shared/defaults';
import type { AccountState, ProviderId, Settings, SyncState } from '@/shared/types';
import { deepMerge, getAccount, getSettings, getSyncState, onStorageKey } from '@/lib/storage';
import { listKeyPreviews, SECRETS_STORAGE_KEY } from '@/lib/secrets';

/** Live settings: re-renders whenever any context changes them. */
export function useSettings(): Settings {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    void getSettings().then(setSettings);
    return onStorageKey<Partial<Settings>>(STORAGE_KEYS.settings, (v) => setSettings(deepMerge(DEFAULT_SETTINGS, v)));
  }, []);
  return settings;
}

export function useAccount(): AccountState {
  const [account, setAccount] = useState<AccountState>(DEFAULT_ACCOUNT);
  useEffect(() => {
    void getAccount().then(setAccount);
    return onStorageKey<AccountState>(STORAGE_KEYS.account, (v) => setAccount({ ...DEFAULT_ACCOUNT, ...v }));
  }, []);
  return account;
}

export function useSyncState(): SyncState {
  const [state, setState] = useState<SyncState>(DEFAULT_SYNC);
  useEffect(() => {
    void getSyncState().then(setState);
    return onStorageKey<SyncState>(STORAGE_KEYS.sync, (v) => setState({ ...DEFAULT_SYNC, ...v }));
  }, []);
  return state;
}

export function useKeyPreviews(): Partial<Record<ProviderId, string>> {
  const [keys, setKeys] = useState<Partial<Record<ProviderId, string>>>({});
  useEffect(() => {
    void listKeyPreviews().then(setKeys);
    return onStorageKey(SECRETS_STORAGE_KEY, () => void listKeyPreviews().then(setKeys));
  }, []);
  return keys;
}

/** Applies theme + glass level to <html> and caches them for theme-init.js. */
export function useApplyTheme(settings: Settings): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches);
      root.classList.toggle('dark', dark);
      root.dataset.glass = settings.glass;
    };
    apply();
    try {
      localStorage.setItem('ignite-theme', settings.theme);
      localStorage.setItem('ignite-glass', settings.glass);
    } catch {
      // Storage can be unavailable; the theme still applies for this session.
    }
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme, settings.glass]);
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
