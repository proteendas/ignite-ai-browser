import { getAccount, getSettings, setAccount } from './storage';
import { blockedMessage, isBlockPage } from './httpError';
import { readSse } from './sse';
import type { AccountState, AccountUser, ChatMode, Tone } from '@/shared/types';

/**
 * Client for an IgniteAI Studio deployment (the ai-rag app).
 *
 * Authentication is the studio's own NextAuth JWT session cookie, held in this
 * browser profile's cookie jar. The extension has host permission for the
 * studio origin, so its requests carry that cookie (first-party treatment) and
 * are not subject to CORS. Signing in on the studio website in any tab signs the
 * browser in too, and vice versa — including Google/GitHub OAuth accounts.
 *
 * Endpoints used are the documented contract in ai-rag/docs/api-reference.md;
 * nothing here requires changes to the studio.
 */

export class StudioError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export interface StudioPreferences {
  defaultProvider: string | null;
  defaultModel: string | null;
  defaultTone: string;
  theme: string;
  connectionType: 'cloud' | 'local' | 'auto';
  autoApprove: Record<string, boolean>;
}

export interface StudioThread {
  id: string;
  title: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  metaJson: string | null;
  createdAt: string;
}

export function normalizeStudioUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

async function base(): Promise<string> {
  return normalizeStudioUrl((await getSettings()).studioUrl);
}

async function request(path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const url = `${await base()}${path}`;
  const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal, credentials: 'include', cache: 'no-store' });
  } catch (err) {
    if ((err as Error).name === 'AbortError' && init.signal?.aborted) throw err;
    throw new StudioError(`Can't reach IgniteAI Studio at ${await base()}.`, 0);
  }
  return res;
}

async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await request(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = (await readBody(res)) as { error?: string } & T;
  if (res.status === 401) {
    await markSignedOut();
    throw new StudioError('Your IgniteAI session has expired. Sign in again.', 401);
  }
  if (!res.ok) throw new StudioError(body.error ?? `Studio request failed (${res.status}).`, res.status);
  return body;
}

/**
 * A Studio response's JSON body ({} if it has none). An HTML page in its place came from a proxy,
 * firewall or web filter on the network, not from Studio, and is reported as such.
 */
async function readBody(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text().catch(() => '');
  if (isBlockPage(res, text)) throw new StudioError(blockedMessage('IgniteAI Studio', res), res.status);
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function markSignedOut(): Promise<void> {
  const current = await getAccount();
  if (current.signedIn) {
    await setAccount({ ...current, signedIn: false, user: null, checkedAt: Date.now() });
  }
}

// ---------------------------------------------------------------------------
// Session

/** Reads the NextAuth session and caches the result in storage. */
export async function refreshAccount(): Promise<AccountState> {
  const studioUrl = await base();
  try {
    const res = await request('/api/auth/session', {}, 8_000);
    const session = (await res.json().catch(() => ({}))) as { user?: AccountUser };
    const user = session.user?.email ? session.user : null;
    const state: AccountState = {
      signedIn: Boolean(user),
      user,
      studioUrl,
      checkedAt: Date.now(),
      error: null,
    };
    await setAccount(state);
    return state;
  } catch (err) {
    const prev = await getAccount();
    const state: AccountState = {
      ...prev,
      studioUrl,
      checkedAt: Date.now(),
      error: err instanceof Error ? err.message : 'Studio unreachable.',
    };
    await setAccount(state);
    return state;
  }
}

/**
 * Email + password sign-in through NextAuth's credentials provider: fetch a
 * CSRF token (which also sets the double-submit cookie), then post to the
 * credentials callback with `json=true` so NextAuth answers with JSON instead
 * of a redirect.
 */
export async function signInWithPassword(email: string, password: string): Promise<AccountState> {
  const { csrfToken } = await json<{ csrfToken: string }>('/api/auth/csrf');
  const studioUrl = await base();
  const form = new URLSearchParams({
    email: email.trim(),
    password,
    csrfToken,
    callbackUrl: `${studioUrl}/dashboard`,
    json: 'true',
  });
  const res = await request('/api/auth/callback/credentials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const body = (await readBody(res)) as { url?: string };
  if (!res.ok || (body.url && /[?&]error=/.test(body.url))) {
    throw new StudioError('Incorrect email or password.', 401);
  }
  const state = await refreshAccount();
  if (!state.signedIn) throw new StudioError('Sign-in did not complete. Try “Continue on the web”.', 401);
  return state;
}

export async function register(email: string, password: string, name?: string): Promise<AccountState> {
  await json('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password, name: name?.trim() || undefined }),
  });
  return signInWithPassword(email, password);
}

export async function signOut(): Promise<void> {
  try {
    const { csrfToken } = await json<{ csrfToken: string }>('/api/auth/csrf');
    await request('/api/auth/signout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrfToken, json: 'true' }).toString(),
    });
  } finally {
    await markSignedOut();
    await refreshAccount();
  }
}

/** The studio's own login page, for OAuth providers and password managers. */
export async function webLoginUrl(): Promise<string> {
  const b = await base();
  return `${b}/login?callbackUrl=${encodeURIComponent(`${b}/dashboard`)}`;
}

export async function studioPageUrl(path = '/dashboard'): Promise<string> {
  return `${await base()}${path}`;
}

// ---------------------------------------------------------------------------
// Settings & keys

export async function getPreferences(): Promise<StudioPreferences> {
  return (await json<{ preferences: StudioPreferences }>('/api/preferences')).preferences;
}

export async function putPreferences(patch: Partial<StudioPreferences>): Promise<StudioPreferences> {
  return (
    await json<{ preferences: StudioPreferences }>('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(patch),
    })
  ).preferences;
}

export async function listAccountKeys(): Promise<{ provider: string; keyPreview: string }[]> {
  return (await json<{ keys: { provider: string; keyPreview: string }[] }>('/api/keys')).keys;
}

/**
 * The account's own provider keys, decrypted server-side for the signed-in user
 * so this browser can call providers directly (POST /api/keys/export). Returns
 * null when the studio is older and doesn't offer the endpoint.
 */
export async function exportAccountKeys(): Promise<{ provider: string; apiKey: string }[] | null> {
  const res = await request('/api/keys/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-IgniteAI-Client': 'browser' },
    body: '{}',
  });
  if (res.status === 404 || res.status === 405) return null;
  if (res.status === 401) {
    await markSignedOut();
    throw new StudioError('Your IgniteAI session has expired. Sign in again.', 401);
  }
  const body = (await readBody(res)) as { keys?: { provider: string; apiKey: string }[]; error?: string };
  if (!res.ok) throw new StudioError(body.error ?? `Could not load account keys (${res.status}).`, res.status);
  return body.keys ?? [];
}

export async function saveAccountKey(provider: string, apiKey: string): Promise<void> {
  await json('/api/keys', { method: 'POST', body: JSON.stringify({ provider, apiKey }) });
}

export async function deleteAccountKey(provider: string): Promise<void> {
  await json(`/api/keys/${encodeURIComponent(provider)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Threads & chat

export async function listThreads(): Promise<StudioThread[]> {
  return (await json<{ threads: StudioThread[] }>('/api/threads')).threads;
}

export async function createThread(title: string): Promise<StudioThread> {
  return (
    await json<{ thread: StudioThread }>('/api/threads', {
      method: 'POST',
      body: JSON.stringify({ title }),
    })
  ).thread;
}

export async function getThread(id: string): Promise<{ thread: StudioThread; messages: StudioMessage[] }> {
  return json(`/api/threads/${encodeURIComponent(id)}`);
}

export async function updateThread(id: string, patch: { title?: string; pinned?: boolean }): Promise<void> {
  await json(`/api/threads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function deleteThread(id: string): Promise<void> {
  await json(`/api/threads/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface StudioChatHandlers {
  onMeta?: (meta: { provider?: string; route?: string }) => void;
  onToken: (text: string) => void;
}

/** POST /api/chat and stream its SSE events (meta → token* → done | error). */
export async function streamChat(
  args: { message: string; threadId: string; mode: ChatMode; tone: Tone },
  handlers: StudioChatHandlers,
  signal: AbortSignal
): Promise<{ provider?: string; traceId?: string }> {
  const res = await request(
    '/api/chat',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal,
    },
    0
  );
  if (res.status === 401) {
    await markSignedOut();
    throw new StudioError('Your IgniteAI session has expired. Sign in again.', 401);
  }
  if (!res.ok || !res.body) {
    const body = (await readBody(res)) as { error?: string };
    throw new StudioError(body.error ?? `Studio chat failed (${res.status}).`, res.status);
  }
  let provider: string | undefined;
  let traceId: string | undefined;
  for await (const msg of readSse(res.body, signal)) {
    const data = safeJson(msg.data) as Record<string, unknown> | null;
    if (msg.event === 'meta') {
      provider = typeof data?.provider === 'string' ? data.provider : undefined;
      traceId = typeof data?.traceId === 'string' ? data.traceId : undefined;
      handlers.onMeta?.({ provider, route: typeof data?.route === 'string' ? data.route : undefined });
    } else if (msg.event === 'token' && typeof data?.text === 'string') {
      handlers.onToken(data.text);
    } else if (msg.event === 'error') {
      throw new StudioError(typeof data?.error === 'string' ? data.error : 'Studio chat failed.', 500);
    }
  }
  return { provider, traceId };
}

// ---------------------------------------------------------------------------
// Response feedback → the studio's Observability page

/** 👍 = 1, 👎 = -1, clear = 0 (PATCH /api/observability/traces/[id]). */
export async function rateTrace(traceId: string, rating: -1 | 0 | 1): Promise<void> {
  await json(`/api/observability/traces/${encodeURIComponent(traceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ rating }),
  });
}

/** Implicit quality signals the studio tracks per response. */
export async function traceSignal(traceId: string, signal: 'copied' | 'regenerated' | 'saved' | 'exported'): Promise<void> {
  await json(`/api/observability/traces/${encodeURIComponent(traceId)}/signal`, {
    method: 'POST',
    body: JSON.stringify({ signal }),
  }).catch(() => undefined);
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
