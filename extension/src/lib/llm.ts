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
  /**
   * Auto model only: the next-best models to fall through to when `model` is
   * retired, overloaded or out of quota (providers list models a key can no
   * longer use — e.g. Gemini keeps listing gemini-2.5-flash after retiring it
   * for new keys).
   */
  alternates?: string[];
}

export class LlmError extends Error {
  /** Set when the failure is specific to the model (try another model of the same provider). */
  modelProblem?: 'retired' | 'busy';

  constructor(
    message: string,
    readonly provider: ProviderId,
    readonly retryable = true
  ) {
    super(message);
  }
}

const NON_CHAT =
  /embed|whisper|tts|audio|transcri|moderation|guard|rerank|dall-?e|image|speech|clip|sdxl|stable-diffusion|flux|ocr|vision-preview|lyria|robotics|computer-use|deep-research|antigravity|nano-banana|veo|imagen|aqa|customtools/i;
const MODEL_CACHE_TTL = 60 * 60 * 1000;
/** How long a model the provider called retired is skipped by the auto pick. */
const BAD_MODEL_TTL = 7 * 24 * 60 * 60 * 1000;
/** How long a model that was overloaded or out of quota is tried last. */
const BUSY_MODEL_TTL = 10 * 60 * 1000;
const MAX_ALTERNATES = 4;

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

/**
 * Provider APIs answer errors in JSON. An HTML body means something between the browser and the
 * provider (a company proxy, firewall or web filter) answered with its own block page instead.
 */
function isBlockPage(res: Response, text: string): boolean {
  return /text\/html/i.test(res.headers.get('content-type') ?? '') || /<(!doctype|html|head|body|script)[\s>]/i.test(text);
}

function blockedMessage(id: ProviderId, res: Response): string {
  let host = '';
  try {
    host = new URL(res.url).host;
  } catch {
    // keep it generic
  }
  return (
    `${PROVIDER_BY_ID[id].label} never got the request (${res.status}): a proxy, firewall or web filter on this network ` +
    `answered with its own block page. Try another network, or ask your IT team to allow ${host || 'the provider'}.`
  );
}

async function errorDetail(res: Response, id: ProviderId): Promise<string> {
  const text = await res.text().catch(() => '');
  if (isBlockPage(res, text)) throw new LlmError(blockedMessage(id, res), id);
  try {
    const msg = errorMessageOf(JSON.parse(text));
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
  if (!res.ok) throw new LlmError(listError(id, res.status, await errorDetail(res, id)), id);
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

/** Error message from a provider's JSON error body (object, string, or Gemini's one-element array). */
function errorMessageOf(parsed: unknown): string | undefined {
  const body = (Array.isArray(parsed) ? parsed[0] : parsed) as { error?: { message?: string } | string; message?: string } | undefined;
  if (!body || typeof body !== 'object') return undefined;
  return typeof body.error === 'string' ? body.error : body.error?.message ?? body.message;
}

/** Model family version, e.g. gemini-3.5-flash → 3.5, llama-3.3-70b → 3.3, gpt-4.1-mini → 4.1. */
function modelVersion(m: string): number {
  const v = /(?:^|[/-])(?:gemini|gemma|gpt|llama|qwen|mistral|claude|deepseek|phi|command|grok|kimi|glm)[-_]?(\d+(?:\.\d+)?)/i.exec(m);
  return v ? Number(v[1]) : 0;
}

/**
 * Best model first: instruction-tuned, newer, larger, stable over preview —
 * same heuristic spirit as the studio's modelDiscovery. Newer versions win
 * because providers retire old models for new keys while still listing them.
 */
export function rankModels(ids: string[]): string[] {
  const score = (m: string) => {
    let s = 0;
    if (/instruct|chat|turbo|versatile|flash|sonnet|gpt-4|gpt-5|command|mistral-(small|medium|large)|-it$/i.test(m)) s += 4;
    s += Math.min(modelVersion(m), 10) * 1.5;
    const size = Number(/(\d+)b\b/i.exec(m)?.[1] ?? 0);
    s += Math.min(size, 120) / 20;
    if (/preview|exp|beta|deprecated|legacy|vision|-latest$/i.test(m)) s -= 2;
    if (/mini|small|8b|instant|nano|flash-lite|lite/i.test(m)) s += 0.5;
    // Open-weight Gemma on the Gemini API has much tighter rate limits than Gemini itself.
    if (/gemma/i.test(m)) s -= 6;
    return s;
  };
  return ids.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

async function badModels(id: ProviderId): Promise<Record<string, number>> {
  const all = (await idbGet<Record<string, number>>('models', `${id}:bad`)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < BAD_MODEL_TTL));
}

async function markModelBad(id: ProviderId, model: string): Promise<void> {
  await idbPut('models', { ...(await badModels(id)), [model]: Date.now() }, `${id}:bad`);
}

async function busyModels(id: ProviderId): Promise<Record<string, number>> {
  const all = (await idbGet<Record<string, number>>('models', `${id}:busy`)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < BUSY_MODEL_TTL));
}

async function markModelBusy(id: ProviderId, model: string): Promise<void> {
  await idbPut('models', { ...(await busyModels(id)), [model]: Date.now() }, `${id}:busy`);
}

/**
 * Auto pick for a provider: last model that worked, then the ranked list minus
 * retired ones. Models that were just busy / out of quota go last.
 */
async function autoModels(id: ProviderId, settings: Settings): Promise<string[]> {
  const models = await listModels(id, settings);
  const bad = await badModels(id);
  const busy = await busyModels(id);
  const usable = models.filter((m) => !bad[m]);
  const ready = [...usable.filter((m) => !busy[m]), ...usable.filter((m) => busy[m])];
  const good = (await idbGet<{ model: string }>('models', `${id}:good`))?.model;
  return good && ready.includes(good) && !busy[good] ? [good, ...ready.filter((m) => m !== good)] : ready;
}

/** Model family without version numbers: gemini-3.6-flash and gemini-3.8-flash share one. */
function modelFamily(m: string): string {
  return m
    .toLowerCase()
    .replace(/^models\//, '')
    .replace(/-(preview|exp|experimental|latest|beta)\b.*$/, '')
    .replace(/[\d.]+/g, '');
}

/**
 * Fallbacks for the primary model: the next two in rank order, plus the best
 * models of other families (a "lite" or "pro" tier). Quotas and overload are
 * per model, so a different tier is often what still answers when the newest
 * models of one family are all exhausted.
 */
export function pickAlternates(ranked: string[], max = MAX_ALTERNATES): string[] {
  const [primary, ...rest] = ranked;
  if (!primary) return [];
  const chosen = new Set(rest.slice(0, Math.min(2, max)));
  const families = new Set([primary, ...chosen].map(modelFamily));
  for (const m of rest) {
    if (chosen.size >= max) break;
    if (!families.has(modelFamily(m))) {
      chosen.add(m);
      families.add(modelFamily(m));
    }
  }
  for (const m of rest) {
    if (chosen.size >= max) break;
    chosen.add(m);
  }
  return rest.filter((m) => chosen.has(m));
}

export async function runtimeFor(id: ProviderId, settings: Settings): Promise<ProviderRuntime | null> {
  const ep = await endpointFor(id, settings);
  if (!ep) return null;
  const info = PROVIDER_BY_ID[id];
  let model = settings.providers[id]?.model?.trim() || '';
  let alternates: string[] | undefined;
  if (!model && id !== 'azure-openai') {
    try {
      const ranked = await autoModels(id, settings);
      model = ranked[0] ?? '';
      alternates = pickAlternates(ranked);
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
    alternates,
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

type ChatOpts = { stream: boolean; temperature?: number; maxTokens?: number; json?: boolean; signal?: AbortSignal };

/**
 * Sends the chat request; in Auto model mode a model the provider retired,
 * or one that is overloaded / out of quota, falls through to the next-best
 * model. The model that answered is remembered for next time.
 */
async function postChat(rt: ProviderRuntime, messages: LlmMessage[], opts: ChatOpts): Promise<Response> {
  const models = [rt.model, ...(rt.alternates ?? [])];
  for (let i = 0; ; i++) {
    try {
      const res = await postChatOnce({ ...rt, model: models[i] }, messages, opts);
      if (i > 0) {
        rt.model = models[i];
        rt.alternates = models.slice(i + 1);
        void idbPut('models', { model: models[i] }, `${rt.id}:good`);
      }
      return res;
    } catch (err) {
      const last = i >= models.length - 1;
      if (!(err instanceof LlmError) || !err.modelProblem || last) throw err;
      if (err.modelProblem === 'retired') void markModelBad(rt.id, models[i]);
      else void markModelBusy(rt.id, models[i]);
    }
  }
}

async function postChatOnce(rt: ProviderRuntime, messages: LlmMessage[], opts: ChatOpts): Promise<Response> {
  const body: Record<string, unknown> = {
    messages,
    stream: opts.stream,
    temperature: opts.temperature ?? 0.3,
  };
  if (rt.model) body.model = rt.model;
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  let res: Response;
  const send = () =>
    fetch(rt.chatUrl, {
      method: 'POST',
      headers: rt.headers,
      body: JSON.stringify(body),
      signal: opts.signal,
      credentials: 'omit',
    });
  try {
    try {
      res = await send();
    } catch (err) {
      if ((err as Error).name !== 'TypeError') throw err;
      // A dropped connection (network blip, provider reset) gets one quick retry.
      console.warn(`IgniteAI: request to ${rt.label} failed (${(err as Error).message}); retrying once`);
      await new Promise((r) => setTimeout(r, 700));
      res = await send();
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    if ((err as Error).name === 'TimeoutError') throw new LlmError(`${rt.label} didn't answer in time.`, rt.id, true);
    console.warn(`IgniteAI: request to ${rt.label} failed:`, err);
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
    // Retryable: another provider may be reachable from this network.
    if (isBlockPage(res, text)) throw new LlmError(blockedMessage(rt.id, res), rt.id, true);
    let detail = text.slice(0, 300);
    try {
      detail = errorMessageOf(JSON.parse(text)) ?? detail;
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
    if ((res.status === 404 || res.status === 400) && /model/i.test(detail) && /not (found|exist|available|supported)|no longer|retired|deprecat|decommission|invalid model|does not exist/i.test(detail)) {
      const err = new LlmError(
        `${rt.label} doesn't offer the model "${rt.model}" to this key. Pick another in Settings → AI engine.`,
        rt.id,
        true
      );
      err.modelProblem = 'retired';
      throw err;
    }
    if (res.status === 429 || res.status === 503 || res.status === 529) {
      const quota = /quota|billing|plan/i.test(detail);
      const err = new LlmError(
        quota
          ? `${rt.label}: this key is out of quota for "${rt.model}"${detail ? ` (${detail.slice(0, 120)})` : ''}.`
          : `${rt.label} is busy right now (${res.status}). Try again in a moment.`,
        rt.id,
        true
      );
      err.modelProblem = 'busy';
      throw err;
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
  const body = (await res.json()) as { choices?: { message?: { content?: string | null }; finish_reason?: string }[] };
  const choice = body.choices?.[0];
  const text = choice?.message?.content ?? '';
  if (!text.trim() && choice?.finish_reason === 'length' && opts.maxTokens) {
    // Thinking models (Gemini 3, o-series, gpt-oss…) spend max_tokens on hidden
    // reasoning before writing anything; ask again with room for the answer.
    return complete(rt, messages, { ...opts, maxTokens: undefined });
  }
  return text;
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
