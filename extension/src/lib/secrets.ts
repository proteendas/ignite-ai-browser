import { idbGet, idbPut } from './idb';
import type { ProviderId } from '@/shared/types';

/** Provider API keys plus non-provider secrets (e.g. the Brave Search API key). */
export type SecretId = ProviderId | 'brave-search';

/**
 * Provider API keys, encrypted at rest with AES-256-GCM.
 *
 * The AES key is generated once with `extractable: false` and stored as a
 * CryptoKey in IndexedDB, so its raw bytes can never be read back out by
 * script — only used to encrypt/decrypt inside this extension's origin. The
 * ciphertext lives in chrome.storage.local. This mirrors the studio's rule that
 * keys are never stored in plaintext (ai-rag/specs/constitution.md §2).
 *
 * Keys are never logged and never sent anywhere except the provider they
 * belong to (or, if the user opts in, the studio's own encrypted key store).
 */

const STORE_KEY = 'secrets';
const CRYPTO_KEY_ID = 'provider-keys-v1';

interface EncryptedEntry {
  iv: string;
  data: string;
  preview: string;
}

type SecretMap = Partial<Record<SecretId, EncryptedEntry>>;

const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function cryptoKey(): Promise<CryptoKey> {
  const existing = await idbGet<CryptoKey>('crypto', CRYPTO_KEY_ID);
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  await idbPut('crypto', key, CRYPTO_KEY_ID);
  return key;
}

async function readMap(): Promise<SecretMap> {
  return ((await chrome.storage.local.get(STORE_KEY))[STORE_KEY] as SecretMap | undefined) ?? {};
}

export function previewKey(apiKey: string): string {
  const k = apiKey.trim();
  return k.length <= 8 ? '••••' : `${k.slice(0, 4)}…${k.slice(-4)}`;
}

export async function setProviderKey(provider: SecretId, apiKey: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await cryptoKey(),
    new TextEncoder().encode(apiKey.trim())
  );
  const map = await readMap();
  map[provider] = { iv: b64(iv), data: b64(data), preview: previewKey(apiKey) };
  await chrome.storage.local.set({ [STORE_KEY]: map });
}

export async function getProviderKey(provider: SecretId): Promise<string | null> {
  const entry = (await readMap())[provider];
  if (!entry) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(entry.iv) },
      await cryptoKey(),
      unb64(entry.data)
    );
    return new TextDecoder().decode(plain);
  } catch {
    // The CryptoKey was lost (profile data cleared): the ciphertext is unreadable.
    return null;
  }
}

export async function removeProviderKey(provider: SecretId): Promise<void> {
  const map = await readMap();
  delete map[provider];
  await chrome.storage.local.set({ [STORE_KEY]: map });
}

/** Provider id → masked preview, for display. */
export async function listKeyPreviews(): Promise<Partial<Record<SecretId, string>>> {
  const map = await readMap();
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v!.preview]));
}

export const SECRETS_STORAGE_KEY = STORE_KEY;
