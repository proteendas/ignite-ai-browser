import { CLOUD_PRIORITY, LOCAL_PRIORITY, PROVIDER_BY_ID } from '@/shared/providers';
import type { ProviderId, Settings } from '@/shared/types';
import { idbGet, idbPut } from './idb';
import { getProviderKey, listKeyPreviews } from './secrets';
import { readSse } from './sse';

/**
 * Direct (browser → provider) chat client. Every supported provider is reached
 * through an OpenAI-compatible endpoint, so one streaming implementation
 * covers the cloud catalogue and local runtimes alike. Mirrors the studio's
 * behaviour: models are discovered from the key rather than hardcoded, and a
 * failing provider fails over to the next configured one.
 */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderRuntime {
  id: ProviderId;
  label: string;
  chatUrl: string;
  modelsUrl: string | null;
  headers: Record<string, string>;
  model: string;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly provider: ProviderId,
    readonly retryable = true
  ) {
    super(message);
  }
}

const NON_CHAT = /embed|whisper|tts|audio|transcri|moderation|guard|rerank|dall-?e|image|speech|clip|sdxl|stable-diffusion|flux|ocr|vision-preview/i;
const MODEL_CACHE_TTL = 60 * 60 * 1000;

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

async function endpointFor(
  id: ProviderId,
  settings: Settings
): Promise<{ base: string; chatUrl: string; modelsUrl: string | null; headers: Record<string, string> } | null> {
  const info = PROVIDER_BY_ID[id];
  const cfg = settings.providers[id] ?? {};
  const key = info.needsKey || id === 'custom' ? await getProviderKey(id) : null;
  if (info.needsKey && !key) return null;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (id === 'azure-openai') {
    if (!cfg.endpoint || !cfg.deployment) return null;
    const base = `${trimSlash(cfg.endpoint)}/openai/deployments/${encodeURIComponent(cfg.deployment)}`;
    const v = cfg.apiVersion || '2024-10-21';
    headers['api-key'] = key!;
    return { base, chatUrl: `${base}/chat/completions?api-version=${v}`, modelsUrl: null, headers };
  }

  let base = trimSlash(cfg.baseUrl || info.baseUrl);
  if (id === 'cloudflare-workers-ai') {
    if (!cfg.accountId) return null;
    base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/ai/v1`;
  }
  if (!base) return null;
  if (key) headers.Authorization = `Bearer ${key}`;
  if (id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://igniteai.browser';
    headers['X-Title'] = 'IgniteAI Browser';
  }
  const modelsUrl = info.modelsUrl === undefined ? `${base}/models` : info.modelsUrl;
  return { base, chatUrl: `${base}/chat/completions`, modelsUrl, headers };
}

/** Human explanation for a failed model listing, with the fix. */
function listError(id: ProviderId, status: number, detail: string): string {
  const label = PROVIDER_BY_ID[id].label;
  const local = PROVIDER_BY_ID[id].kind === 'local';
  if (status === 401) return `${label} rejected the API key (401). Check the key in Settings → AI engine.`;
  if (status === 403) {
    if (id === 'ollama') {
      return 'Ollama refused the request (403). Update Ollama, or start it with OLLAMA_ORIGINS="*" so the browser may use it.';
    }
    if (local) return `${label} refused the request (403). Allow requests from the browser in its server settings.`;
    return `${label} refused access (403)${detail ? `: ${detail}` : ''}. The key may lack permission to list models, or the account/region isn't enabled.`;
  }
  if (status === 404) return `${label} has no model list at this address. Pick a model by name instead.`;
  return `${label} couldn't list models (${status})${detail ? `: ${detail}` : ''}.`;
}

async function errorDetail(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const msg = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? parsed.message;
    if (msg) return msg.slice(0, 200);
  } catch {
    // not JSON
  }
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** Lists chat-capable model ids the configured key/runtime can use. */
export async function listModels(id: ProviderId, settings: Settings, force = false): Promise<string[]> {
  const cacheKey = `${id}:${settings.providers[id]?.baseUrl ?? ''}`;
  if (!force) {
    const cached = await idbGet<{ at: number; models: string[] }>('models', cacheKey);
    if (cached && Date.now() - cached.at < MODEL_CACHE_TTL) return cached.models;
  }
  const ep = await endpointFor(id, settings);
  if (!ep) return [];
  if (!ep.modelsUrl) return PROVIDER_BY_ID[id].knownModels ?? [];
  // Only the auth header goes to the model list (some lists reject a JSON content type on GET).
  const headers = { ...ep.headers };
  delete headers['Content-Type'];
  let res: Response;
  try {
    res = await fetch(ep.modelsUrl, { headers, signal: AbortSignal.timeout(10_000), credentials: 'omit' });
  } catch {
    const local = PROVIDER_BY_ID[id].kind === 'local';
    throw new LlmError(
      local ? `${PROVIDER_BY_ID[id].label} isn't reachable at ${ep.base}. Is it running?` : `Couldn't reach ${PROVIDER_BY_ID[id].label}.`,
      id
    );
  }
  if (!res.ok) throw new LlmError(listError(id, res.status, await errorDetail(res)), id);
  type Entry = { id?: string; name?: string; model?: string };
  const body = (await res.json()) as Entry[] | { data?: Entry[]; models?: Entry[]; result?: Entry[] };
  const list: Entry[] = Array.isArray(body) ? body : body.data ?? body.models ?? body.result ?? [];
  const ids = list
    .map((m) => m.id || m.name || m.model || '')
    .map((m) => m.replace(/^models\//, ''))
    .filter((m) => m && !NON_CHAT.test(m));
  const models = rankModels([...new Set(ids)]);
  await idbPut('models', { at: Date.now(), models }, cacheKey);
  return models;
}

/** Prefer instruction-tuned, larger, newer ids — same heuristic spirit as the studio's modelDiscovery. */
function rankModels(ids: string[]): string[] {
  const score = (m: string) => {
    let s = 0;
    if (/instruct|chat|turbo|versatile|flash|sonnet|gpt-4|command|mistral-(small|medium|large)/i.test(m)) s += 4;
    const size = Number(/(\d+)b\b/i.exec(m)?.[1] ?? 0);
    s += Math.min(size, 120) / 20;
    if (/preview|exp|beta|deprecated|legacy|vision/i.test(m)) s -= 2;
    if (/mini|small|8b|instant|nano|flash-lite/i.test(m)) s += 0.5;
    return s;
  };
  return ids.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

export async function runtimeFor(id: ProviderId, settings: Settings): Promise<ProviderRuntime | null> {
  const ep = await endpointFor(id, settings);
  if (!ep) return null;
  const info = PROVIDER_BY_ID[id];
  let model = settings.providers[id]?.model?.trim() || '';
  if (!model && id !== 'azure-openai') {
    try {
      const models = await listModels(id, settings);
      model = (info.fallbackModel && models.includes(info.fallbackModel) ? info.fallbackModel : models[0]) ?? '';
    } catch {
      // Listing is best-effort; fall back to the catalogue default below.
    }
    model ||= info.fallbackModel;
  }
  if (!model && id !== 'azure-openai') return null;
  return {
    id,
    label: info.label,
    chatUrl: ep.chatUrl,
    modelsUrl: ep.modelsUrl,
    headers: ep.headers,
    model,
  };
}

const reachability = new Map<string, { at: number; ok: boolean }>();

/** Fast liveness probe for local runtimes, cached for 30s. */
export async function isReachable(id: ProviderId, settings: Settings): Promise<boolean> {
  const ep = await endpointFor(id, settings);
  if (!ep?.modelsUrl) return false;
  const hit = reachability.get(ep.modelsUrl);
  if (hit && Date.now() - hit.at < 30_000) return hit.ok;
  let ok = false;
  try {
    const headers = { ...ep.headers };
    delete headers['Content-Type'];
    ok = (await fetch(ep.modelsUrl, { headers, signal: AbortSignal.timeout(1_500), credentials: 'omit' })).ok;
  } catch {
    ok = false;
  }
  reachability.set(ep.modelsUrl, { at: Date.now(), ok });
  return ok;
}

/**
 * Ordered direct-provider candidates for the current settings, following the
 * studio's CONNECTION_TYPE semantics: `local` = local runtimes only, `cloud` =
 * keyed cloud providers only, `auto` = reachable local first, then cloud.
 */
export async function directCandidates(settings: Settings): Promise<ProviderId[]> {
  const keyed = await listKeyPreviews();
  const cloud = CLOUD_PRIORITY.filter((id) => keyed[id]);
  const localConfigured = LOCAL_PRIORITY.filter((id) => id !== 'custom' || settings.providers.custom?.baseUrl);
  const local: ProviderId[] = [];
  if (settings.connectionType !== 'cloud') {
    for (const id of localConfigured) if (await isReachable(id, settings)) local.push(id);
  }
  let ordered: ProviderId[] =
    settings.connectionType === 'local' ? local : settings.connectionType === 'cloud' ? cloud : [...local, ...cloud];
  const preferred = settings.defaultProvider;
  if (preferred && ordered.includes(preferred)) {
    ordered = [preferred, ...ordered.filter((p) => p !== preferred)];
  }
  return ordered;
}

async function postChat(
  rt: ProviderRuntime,
  messages: LlmMessage[],
  opts: { stream: boolean; temperature?: number; maxTokens?: number; json?: boolean; signal?: AbortSignal }
): Promise<Response> {
  const body: Record<string, unknown> = {
    messages,
    stream: opts.stream,
    temperature: opts.temperature ?? 0.3,
  };
  if (rt.model) body.model = rt.model;
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  let res: Response;
  try {
    res = await fetch(rt.chatUrl, {
      method: 'POST',
      headers: rt.headers,
      body: JSON.stringify(body),
      signal: opts.signal,
      credentials: 'omit',
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    const local = PROVIDER_BY_ID[rt.id].kind === 'local';
    throw new LlmError(
      local
        ? `${rt.label} isn't reachable. Is it running?${rt.id === 'ollama' ? ' (ollama serve)' : ''}`
        : `Couldn't reach ${rt.label}.`,
      rt.id
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let detail = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? detail;
    } catch {
      // Not JSON; keep the raw snippet.
    }
    const retryable = res.status >= 429;
    if (res.status === 401) {
      throw new LlmError(`${rt.label} rejected the API key. Update it in Settings → AI engine.`, rt.id, true);
    }
    if (res.status === 403) {
      throw new LlmError(listError(rt.id, 403, detail), rt.id, true);
    }
    if (res.status === 404 && /model/i.test(detail)) {
      throw new LlmError(
        `${rt.label} doesn't offer the model "${rt.model}". Pick another in Settings → AI engine.`,
        rt.id,
        true
      );
    }
    throw new LlmError(`${rt.label} error (${res.status}): ${detail || res.statusText}`, rt.id, retryable);
  }
  return res;
}

export async function* streamChat(
  rt: ProviderRuntime,
  messages: LlmMessage[],
  opts: { temperature?: number; maxTokens?: number; signal?: AbortSignal } = {}
): AsyncGenerator<string> {
  const res = await postChat(rt, messages, { ...opts, stream: true });
  if (!res.body) throw new LlmError(`${rt.label} returned an empty stream.`, rt.id);
  for await (const msg of readSse(res.body, opts.signal)) {
    if (msg.data === '[DONE]') return;
    try {
      const chunk = JSON.parse(msg.data) as {
        choices?: { delta?: { content?: string | null } }[];
        error?: { message?: string };
      };
      if (chunk.error) throw new LlmError(chunk.error.message ?? 'Stream error.', rt.id);
      const piece = chunk.choices?.[0]?.delta?.content;
      if (piece) yield piece;
    } catch (err) {
      if (err instanceof LlmError) throw err;
      // Ignore keep-alive / malformed lines.
    }
  }
}

export async function complete(
  rt: ProviderRuntime,
  messages: LlmMessage[],
  opts: { temperature?: number; maxTokens?: number; signal?: AbortSignal } = {}
): Promise<string> {
  const res = await postChat(rt, messages, { ...opts, stream: false });
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? '';
}

/** Resolves the first working direct provider (explicit choice, or candidates in order). */
export async function resolveDirect(
  settings: Settings,
  explicit?: ProviderId
): Promise<ProviderRuntime[]> {
  const ids = explicit ? [explicit] : await directCandidates(settings);
  const runtimes: ProviderRuntime[] = [];
  for (const id of ids) {
    const rt = await runtimeFor(id, settings);
    if (rt) runtimes.push(rt);
  }
  return runtimes;
}
