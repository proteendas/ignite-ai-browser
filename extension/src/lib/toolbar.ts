import type { AccountState } from '@/shared/types';

/**
 * Mirrors the IgniteAI account onto the browser's toolbar avatar (the round
 * profile button next to the menu), the way Comet shows the Perplexity
 * account. Uses chrome.igniteBrowserPrivate, which only exists inside IgniteAI
 * Browser; in a stock Chromium (development) this is a no-op.
 */

interface AccountDetails {
  name: string;
  givenName?: string;
  pictureBase64?: string;
}

interface IgniteBrowserPrivate {
  setAccount(details: AccountDetails): Promise<void>;
  clearAccount(): Promise<void>;
}

const SIZE = 256;

function nativeApi(): IgniteBrowserPrivate | null {
  const api = (chrome as unknown as { igniteBrowserPrivate?: IgniteBrowserPrivate }).igniteBrowserPrivate;
  return api && typeof api.setAccount === 'function' ? api : null;
}

export function initialsOf(name: string | null | undefined, email: string): string {
  const source = (name ?? '').trim() || email.split('@')[0] || '?';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Square PNG of the account picture (center-cropped), or null if it can't be loaded. */
async function pictureFromUrl(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(SIZE, SIZE);
    const ctx = canvas.getContext('2d');
    if (!ctx || !side) return null;
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    bitmap.close();
    return await canvas.convertToBlob({ type: 'image/png' });
  } catch {
    return null;
  }
}

/** IgniteAI-red tile with the account's initials, for accounts without a picture. */
async function initialsPicture(initials: string): Promise<Blob | null> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  gradient.addColorStop(0, '#ed1515');
  gradient.addColorStop(1, '#c40e0e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${initials.length > 1 ? 104 : 120}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials, SIZE / 2, SIZE / 2 + 6);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** Key of what is currently shown, so unrelated account refreshes don't redraw. */
let shown: string | null = null;

export async function mirrorAccountToToolbar(account: AccountState | null | undefined, force = false): Promise<void> {
  const api = nativeApi();
  if (!api) return;
  const user = account?.signedIn ? account.user : null;
  const key = user ? JSON.stringify([user.email, user.name ?? '', user.image ?? '']) : '';
  if (!force && key === shown) return;
  try {
    if (!user) {
      await api.clearAccount();
      shown = '';
      return;
    }
    const name = (user.name ?? '').trim() || user.email.split('@')[0];
    const picture = (user.image ? await pictureFromUrl(user.image) : null) ?? (await initialsPicture(initialsOf(user.name, user.email)));
    await api.setAccount({
      name,
      givenName: name.split(/\s+/)[0],
      pictureBase64: picture ? await toBase64(picture) : undefined,
    });
    shown = key;
  } catch (err) {
    console.warn('IgniteAI: could not update the toolbar avatar', err);
  }
}
