/**
 * Shared types for every extension context (service worker, new tab, side
 * panel, settings). Field names that sync with IgniteAI Studio deliberately
 * match the studio's `/api/preferences` contract (see lib/sync.ts).
 */

export type ThemePref = 'dark' | 'light' | 'system';
export type GlassLevel = 'subtle' | 'standard' | 'vivid';
export type ConnectionType = 'cloud' | 'local' | 'auto';
export type Tone = 'professional' | 'casual' | 'technical' | 'persuasive' | 'formal' | 'playful';
export type SearchEngine = 'google' | 'duckduckgo' | 'bing' | 'brave';

/** Same ids as IgniteAI Studio's providerAdapter, plus browser-local runtimes. */
export type ProviderId =
  | 'groq'
  | 'openai'
  | 'azure-openai'
  | 'mistral'
  | 'cerebras'
  | 'openrouter'
  | 'together'
  | 'github-models'
  | 'gemini'
  | 'cohere'
  | 'huggingface'
  | 'cloudflare-workers-ai'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

/**
 * Which engine answers a chat:
 * - `studio`: the signed-in IgniteAI Studio account (server-side keys, history in the account)
 * - a ProviderId: call that provider directly from the browser with a local key / local runtime
 * - `auto`: studio when signed in, otherwise the best configured direct provider
 */
export type EngineChoice = 'auto' | 'studio' | ProviderId;

export interface ProviderConfig {
  /** Override base URL (local runtimes, custom OpenAI-compatible servers). */
  baseUrl?: string;
  /** Pinned model id. Empty means "discover from the provider's /models". */
  model?: string;
  /** Cloudflare Workers AI account id. */
  accountId?: string;
  /** Azure OpenAI resource endpoint, e.g. https://my-resource.openai.azure.com */
  endpoint?: string;
  /** Azure OpenAI deployment name (not a model name). */
  deployment?: string;
  /** Azure OpenAI api-version query parameter. */
  apiVersion?: string;
}

export type AgentToolName =
  | 'read_page'
  | 'click'
  | 'type'
  | 'select_option'
  | 'press_key'
  | 'scroll'
  | 'navigate'
  | 'go_back'
  | 'new_tab'
  | 'wait';

export interface Settings {
  version: 1;
  /** Base URL of the IgniteAI Studio deployment accounts sign in to. */
  studioUrl: string;
  theme: ThemePref;
  glass: GlassLevel;
  tone: Tone;
  connectionType: ConnectionType;
  engine: EngineChoice;
  /** Preferred direct provider; null = pick by priority order. */
  defaultProvider: ProviderId | null;
  providers: Partial<Record<ProviderId, ProviderConfig>>;
  /** Whether new chats search the web by default (Perplexity-style answers with sources). */
  webSearch: boolean;
  searchEngine: SearchEngine;
  agent: {
    maxSteps: number;
    /** Tools that run without asking. Synced to the studio as `browser.<tool>` autoApprove keys. */
    autoApprove: Partial<Record<AgentToolName, boolean>>;
  };
}

export interface AccountUser {
  id?: string;
  email: string;
  name?: string | null;
  image?: string | null;
}

export interface AccountState {
  signedIn: boolean;
  user: AccountUser | null;
  studioUrl: string;
  checkedAt: number;
  /** Set when the studio could not be reached (signed-in state is then unknown). */
  error: string | null;
}

export interface SyncState {
  lastSyncAt: number | null;
  lastError: string | null;
  /** Providers that have a key stored in the studio account (preview only — keys never leave the server). */
  accountKeys: { provider: string; keyPreview: string }[];
}

export interface Source {
  n: number;
  title: string;
  url: string;
  snippet: string;
  /** Readable text pulled from the page, fed to the model (not shown in full). */
  excerpt?: string;
}

export interface PageContext {
  url: string;
  title: string;
  text: string;
}

export type ThreadSource = 'account' | 'device';

export interface ThreadSummary {
  id: string;
  source: ThreadSource;
  title: string;
  updatedAt: string;
  pinned: boolean;
}

export interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
  page?: { url: string; title: string };
  provider?: string;
  model?: string;
  createdAt?: string;
}

export interface ThreadView {
  summary: ThreadSummary;
  messages: ChatMessageView[];
}

export type ChatMode = 'general' | 'grounded';

export interface ChatRequest {
  message: string;
  /** Continue an existing thread; omitted to start a new one. */
  thread?: { id: string; source: ThreadSource };
  engine?: EngineChoice;
  mode?: ChatMode;
  web?: boolean;
  page?: PageContext;
}

export type ChatEvent =
  | { type: 'thread'; thread: ThreadSummary }
  | { type: 'status'; text: string }
  | { type: 'sources'; sources: Source[] }
  | { type: 'token'; text: string }
  | { type: 'done'; provider?: string; model?: string; engine: 'studio' | 'direct' }
  | { type: 'error'; error: string };
