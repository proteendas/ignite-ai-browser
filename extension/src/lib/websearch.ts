import type { Source } from '@/shared/types';

/**
 * Keyless web search for sourced answers. Queries DuckDuckGo's HTML endpoint
 * (falling back to Bing's results page), then fetches the top pages and pulls
 * readable text out of them so the model can cite real content as [n].
 *
 * Runs in extension pages, which have DOMParser and host permission for these
 * origins (so no CORS). Every network failure degrades to "fewer sources",
 * never to a failed chat.
 */

const RESULT_LIMIT = 6;
const ENRICH_LIMIT = 4;
const EXCERPT_CHARS = 2200;

function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isHttp(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

async function searchDuckDuckGo(query: string, signal: AbortSignal): Promise<Source[]> {
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ q: query, kl: 'wt-wt' }).toString(),
    signal,
  });
  if (!res.ok) return [];
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const out: Source[] = [];
  for (const r of Array.from(doc.querySelectorAll('.result'))) {
    if (r.classList.contains('result--ad')) continue;
    const a = r.querySelector<HTMLAnchorElement>('a.result__a');
    if (!a) continue;
    let href = a.getAttribute('href') ?? '';
    // Result links are redirectors: //duckduckgo.com/l/?uddg=<encoded target>
    const uddg = /[?&]uddg=([^&]+)/.exec(href)?.[1];
    if (uddg) href = decodeURIComponent(uddg);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!isHttp(href)) continue;
    out.push({ n: out.length + 1, title: textOf(a), url: href, snippet: textOf(r.querySelector('.result__snippet')) });
    if (out.length >= RESULT_LIMIT) break;
  }
  return out;
}

async function searchBing(query: string, signal: AbortSignal): Promise<Source[]> {
  const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en`, { signal });
  if (!res.ok) return [];
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const out: Source[] = [];
  for (const li of Array.from(doc.querySelectorAll('li.b_algo'))) {
    const a = li.querySelector<HTMLAnchorElement>('h2 a');
    const href = a?.getAttribute('href') ?? '';
    if (!a || !isHttp(href)) continue;
    out.push({
      n: out.length + 1,
      title: textOf(a),
      url: href,
      snippet: textOf(li.querySelector('.b_caption p, .b_lineclamp2, .b_lineclamp3')),
    });
    if (out.length >= RESULT_LIMIT) break;
  }
  return out;
}

/** Strips chrome (nav, ads, scripts) and returns the page's main readable text. */
export function extractReadableText(html: string, limit = EXCERPT_CHARS): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc
    .querySelectorAll('script,style,noscript,svg,nav,footer,header,aside,form,iframe,[role=navigation],[aria-hidden=true]')
    .forEach((n) => n.remove());
  const main = doc.querySelector('article, main, [role=main]') ?? doc.body;
  return textOf(main).slice(0, limit);
}

async function enrich(source: Source, signal: AbortSignal): Promise<Source> {
  try {
    const res = await fetch(source.url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(6_000)]),
      redirect: 'follow',
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('text/html')) return source;
    return { ...source, excerpt: extractReadableText(await res.text()) };
  } catch {
    return source;
  }
}

export async function searchWeb(query: string, signal: AbortSignal): Promise<Source[]> {
  let results: Source[] = [];
  try {
    results = await searchDuckDuckGo(query, signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }
  if (!results.length) {
    try {
      results = await searchBing(query, signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
    }
  }
  const enriched = await Promise.all(results.slice(0, ENRICH_LIMIT).map((s) => enrich(s, signal)));
  return [...enriched, ...results.slice(ENRICH_LIMIT)];
}

export function faviconUrl(pageUrl: string, size = 32): string {
  return `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
