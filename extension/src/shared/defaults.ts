import type { AccountState, Settings, SyncState } from './types';

/**
 * Default IgniteAI Studio deployment. Overridable at build time with
 * VITE_STUDIO_URL (see extension/.env.example) and by users in Settings.
 */
export const DEFAULT_STUDIO_URL = (
  import.meta.env.VITE_STUDIO_URL || 'https://ignite-ai-studio.vercel.app'
).replace(/\/+$/, '');

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  studioUrl: DEFAULT_STUDIO_URL,
  theme: 'dark',
  glass: 'standard',
  tone: 'professional',
  connectionType: 'auto',
  engine: 'auto',
  defaultProvider: null,
  providers: {},
  webSearch: true,
  searchEngine: 'google',
  searchProvider: 'duckduckgo',
  searxngUrl: '',
  agent: {
    maxSteps: 12,
    // Read-only tools run freely; anything that changes a page or navigates asks first.
    autoApprove: { read_page: true, scroll: true, wait: true },
  },
};

export const DEFAULT_ACCOUNT: AccountState = {
  signedIn: false,
  user: null,
  studioUrl: DEFAULT_STUDIO_URL,
  checkedAt: 0,
  error: null,
};

export const DEFAULT_SYNC: SyncState = {
  lastSyncAt: null,
  lastError: null,
  accountKeys: [],
  importedKeys: {},
  keyImport: null,
};

export const STORAGE_KEYS = {
  settings: 'settings',
  account: 'account',
  sync: 'syncState',
  /** chrome.storage.session: text handed from a context menu / omnibox to the side panel. */
  pendingPrompt: 'pendingPrompt',
} as const;

export const SEARCH_URLS: Record<Settings['searchEngine'], string> = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
  brave: 'https://search.brave.com/search?q=',
};
