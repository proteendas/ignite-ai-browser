import type { ProviderId } from './types';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  kind: 'cloud' | 'local';
  /** OpenAI-compatible base URL (".../v1"). Empty for providers built from config. */
  baseUrl: string;
  needsKey: boolean;
  /** Used only when the provider refuses to list models and none is pinned. */
  fallbackModel: string;
  /** Model-list endpoint when it isn't `${baseUrl}/models`; null = the provider has none. */
  modelsUrl?: string | null;
  /** A few well-known models, offered when discovery isn't possible. */
  knownModels?: string[];
  /** Exists in IgniteAI Studio's provider list, so keys/defaults can sync with the account. */
  inStudio: boolean;
  keyUrl?: string;
  /** Extra config fields shown in Settings. */
  fields?: ('baseUrl' | 'accountId' | 'endpoint' | 'deployment' | 'apiVersion')[];
  note?: string;
}

/**
 * Mirrors IgniteAI Studio's provider catalogue (ai-rag/docs/providers.md) so a
 * key or default chosen here means the same thing in the studio. Every cloud
 * provider is reached through its OpenAI-compatible endpoint, which keeps the
 * browser to a single streaming client.
 */
export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'groq',
    label: 'Groq',
    kind: 'cloud',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    fallbackModel: 'llama-3.1-8b-instant',
    inStudio: true,
    keyUrl: 'https://console.groq.com/keys',
    note: 'Free tier, very fast.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'cloud',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    fallbackModel: 'gpt-4o-mini',
    inStudio: true,
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'azure-openai',
    label: 'Azure OpenAI',
    kind: 'cloud',
    baseUrl: '',
    needsKey: true,
    fallbackModel: '',
    inStudio: true,
    fields: ['endpoint', 'deployment', 'apiVersion'],
    note: 'Uses a deployment name, not a model name.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    kind: 'cloud',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    fallbackModel: 'mistral-small-latest',
    inStudio: true,
    keyUrl: 'https://console.mistral.ai/api-keys',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    kind: 'cloud',
    baseUrl: 'https://api.cerebras.ai/v1',
    needsKey: true,
    fallbackModel: 'llama3.1-8b',
    inStudio: true,
    keyUrl: 'https://cloud.cerebras.ai',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'cloud',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    fallbackModel: 'meta-llama/llama-3.1-8b-instruct:free',
    inStudio: true,
    keyUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'together',
    label: 'Together AI',
    kind: 'cloud',
    baseUrl: 'https://api.together.xyz/v1',
    needsKey: true,
    fallbackModel: 'meta-llama/Llama-3.2-3B-Instruct-Turbo',
    inStudio: true,
    keyUrl: 'https://api.together.ai/settings/api-keys',
  },
  {
    id: 'github-models',
    label: 'GitHub Models',
    kind: 'cloud',
    baseUrl: 'https://models.github.ai/inference',
    needsKey: true,
    fallbackModel: 'openai/gpt-4.1-mini',
    inStudio: true,
    keyUrl: 'https://github.com/settings/tokens',
    modelsUrl: 'https://models.github.ai/catalog/models',
    note: 'Free with a GitHub account.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'cloud',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    fallbackModel: 'gemini-2.5-flash',
    inStudio: true,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'cohere',
    label: 'Cohere',
    kind: 'cloud',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    needsKey: true,
    fallbackModel: 'command-a-03-2025',
    inStudio: true,
    keyUrl: 'https://dashboard.cohere.com/api-keys',
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    kind: 'cloud',
    baseUrl: 'https://router.huggingface.co/v1',
    needsKey: true,
    fallbackModel: 'meta-llama/Llama-3.1-8B-Instruct',
    inStudio: true,
    keyUrl: 'https://huggingface.co/settings/tokens',
  },
  {
    id: 'cloudflare-workers-ai',
    label: 'Cloudflare Workers AI',
    kind: 'cloud',
    baseUrl: '',
    needsKey: true,
    fallbackModel: '@cf/meta/llama-3.1-8b-instruct',
    inStudio: true,
    modelsUrl: null,
    knownModels: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct', '@cf/qwen/qwen2.5-coder-32b-instruct'],
    fields: ['accountId'],
    keyUrl: 'https://dash.cloudflare.com/profile/api-tokens',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    kind: 'local',
    baseUrl: 'http://localhost:11434/v1',
    needsKey: false,
    fallbackModel: 'llama3.2',
    inStudio: true,
    fields: ['baseUrl'],
    note: 'Runs on this computer, fully offline.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    kind: 'local',
    baseUrl: 'http://localhost:1234/v1',
    needsKey: false,
    fallbackModel: '',
    inStudio: false,
    fields: ['baseUrl'],
    note: 'Start the local server in LM Studio’s Developer tab.',
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    kind: 'local',
    baseUrl: '',
    needsKey: false,
    fallbackModel: '',
    inStudio: false,
    fields: ['baseUrl'],
    note: 'vLLM, llama.cpp server, LocalAI, a gateway — anything that speaks /v1/chat/completions.',
  },
];

export const PROVIDER_BY_ID = Object.fromEntries(PROVIDERS.map((p) => [p.id, p])) as Record<
  ProviderId,
  ProviderInfo
>;

/** Same failover order as the studio (ai-rag/lib/ai/providerAdapter.ts). */
export const CLOUD_PRIORITY: ProviderId[] = [
  'groq',
  'openai',
  'azure-openai',
  'mistral',
  'cerebras',
  'openrouter',
  'together',
  'github-models',
  'gemini',
  'cohere',
  'huggingface',
  'cloudflare-workers-ai',
];

export const LOCAL_PRIORITY: ProviderId[] = ['ollama', 'lmstudio', 'custom'];

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && value in PROVIDER_BY_ID;
}
