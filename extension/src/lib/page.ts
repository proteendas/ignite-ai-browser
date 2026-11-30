import type { PageContext } from '@/shared/types';

/**
 * Reads the active tab for the assistant's "use this page" context. Runs a
 * self-contained function in the page's isolated world, so page scripts can
 * neither see nor tamper with it.
 */

export const RESTRICTED_URL = /^(chrome|edge|brave|about|devtools|view-source|chrome-extension|chrome-untrusted|file):/i;

export function isAutomatable(url: string | undefined): boolean {
  if (!url) return false;
  if (RESTRICTED_URL.test(url)) return false;
  return !/^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/.test(url);
}

export interface OpenTab {
  id: number;
  title: string;
  url: string;
}

/** Web pages open in this window (the ones that can be read as context). */
export async function listOpenTabs(): Promise<OpenTab[]> {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  return tabs
    .filter((t) => t.id !== undefined && isAutomatable(t.url))
    .map((t) => ({ id: t.id!, title: t.title || t.url || 'Untitled', url: t.url! }));
}

/** Reads several tabs in parallel; tabs that can't be read are skipped. */
export async function readTabs(tabIds: number[], limitEach = 8000): Promise<PageContext[]> {
  const results = await Promise.all(tabIds.map((id) => readPage(id, limitEach).catch(() => null)));
  return results.filter((p): p is PageContext => Boolean(p));
}

export async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

function collectPageText(limit: number): { title: string; url: string; text: string } {
  const pick = document.querySelector('article, main, [role=main]') as HTMLElement | null;
  const root = pick && pick.innerText.length > 400 ? pick : document.body;
  const text = (root?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim();
  const selection = String(window.getSelection() ?? '').trim();
  return {
    title: document.title,
    url: location.href,
    text: (selection ? `Selected text:\n${selection}\n\nPage text:\n` : '') + text.slice(0, limit),
  };
}

export async function readPage(tabId: number, limit = 12_000): Promise<PageContext> {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: collectPageText,
    args: [limit],
  });
  const value = result?.result as PageContext | undefined;
  if (!value) throw new Error('Could not read this page.');
  return value;
}
