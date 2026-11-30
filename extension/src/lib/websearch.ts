import type { MediaImage, MediaVideo, Settings, Source } from '@/shared/types';
import { getProviderKey } from './secrets';
import { getSettings } from './storage';

/**
 * Web results for sourced answers, plus the Images / Videos tabs.
 *
 * Backends (Settings → Search):
 * - duckduckgo (default, keyless): DuckDuckGo's public HTML results page,
 *   falling back to Bing's results page.
 * - brave-api: the official Brave Search API (user's key) — web, images, videos.
 * - searxng: a self-hosted SearXNG instance with the JSON format enabled.
 *
 * Without an API, images come from the source pages' own preview images and
 * the public Wikimedia Commons API; videos come from video links among the
 * sources. Every failure degrades to fewer results, never a failed chat.
 */

const RESULT_LIMIT = 8;
const ENRICH_LIMIT = 5;
const EXCERPT_CHARS = 2200;

function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isHttp(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url));
}

function number(list: Omit<Source, 'n'>[]): Source[] {
  return list.slice(0, RESULT_LIMIT).map((s, i) => ({ ...s, n: i + 1 }));
}

// ---------------------------------------------------------------------------
// Web search backends

async function searchDuckDuckGo(query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ q: query, kl: 'wt-wt' }).toString(),
    signal,
  });
  if (!res.ok) return [];
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const out: Omit<Source, 'n'>[] = [];
  for (const r of Array.from(doc.querySelectorAll('.result'))) {
    if (r.classList.contains('result--ad')) continue;
    const a = r.querySelector<HTMLAnchorElement>('a.result__a');
    let href = a?.getAttribute('href') ?? '';
    const uddg = /[?&]uddg=([^&]+)/.exec(href)?.[1];
    if (uddg) href = decodeURIComponent(uddg);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!a || !isHttp(href)) continue;
    out.push({ title: textOf(a), url: href, snippet: textOf(r.querySelector('.result__snippet')) });
  }
  return out;
}

async function searchBing(query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en`, { signal });
  if (!res.ok) return [];
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const out: Omit<Source, 'n'>[] = [];
  for (const li of Array.from(doc.querySelectorAll('li.b_algo'))) {
    const a = li.querySelector<HTMLAnchorElement>('h2 a');
    const href = a?.getAttribute('href');
    if (!a || !isHttp(href)) continue;
    out.push({ title: textOf(a), url: href, snippet: textOf(li.querySelector('.b_caption p, .b_lineclamp2, .b_lineclamp3')) });
  }
  return out;
}

async function braveFetch<T>(path: string, query: string, signal: AbortSignal): Promise<T | null> {
  const key = await getProviderKey('brave-search');
  if (!key) return null;
  const res = await fetch(`https://api.search.brave.com/res/v1/${path}?q=${encodeURIComponent(query)}&count=20`, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': key },
    signal,
  });
  return res.ok ? ((await res.json()) as T) : null;
}

async function searchBrave(query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const body = await braveFetch<{ web?: { results?: { title: string; url: string; description?: string; thumbnail?: { src?: string } }[] } }>(
    'web/search',
    query,
    signal
  );
  return (body?.web?.results ?? [])
    .filter((r) => isHttp(r.url))
    .map((r) => ({
      title: r.title,
      url: r.url,
      snippet: (r.description ?? '').replace(/<[^>]+>/g, ''),
      image: r.thumbnail?.src,
    }));
}

async function searxFetch<T>(settings: Settings, query: string, category: string, signal: AbortSignal): Promise<T | null> {
  const base = settings.searxngUrl.trim().replace(/\/+$/, '');
  if (!isHttp(base)) return null;
  const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&format=json&categories=${category}`, { signal });
  return res.ok ? ((await res.json()) as T) : null;
}

async function searchSearx(settings: Settings, query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const body = await searxFetch<{ results?: { title: string; url: string; content?: string; img_src?: string; thumbnail?: string }[] }>(
    settings,
    query,
    'general',
    signal
  );
  return (body?.results ?? [])
    .filter((r) => isHttp(r.url))
    .map((r) => ({ title: r.title, url: r.url, snippet: r.content ?? '', image: r.img_src || r.thumbnail || undefined }));
}

// ---------------------------------------------------------------------------
// Page enrichment

/** Strips page chrome and returns the main readable text plus the preview image. */
export function extractPage(html: string, baseUrl: string, limit = EXCERPT_CHARS): { text: string; image?: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const og =
    doc.querySelector('meta[property="og:image"]')?.getAttribute('content') ??
    doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content') ??
    undefined;
  let image: string | undefined;
  try {
    image = og ? new URL(og, baseUrl).toString() : undefined;
  } catch {
    image = undefined;
  }
  doc
    .querySelectorAll('script,style,noscript,svg,nav,footer,header,aside,form,iframe,[role=navigation],[aria-hidden=true]')
    .forEach((n) => n.remove());
  const main = doc.querySelector('article, main, [role=main]') ?? doc.body;
  return { text: textOf(main).slice(0, limit), image: isHttp(image) ? image : undefined };
}

/** Back-compat helper: readable text only. */
export function extractReadableText(html: string, limit = EXCERPT_CHARS): string {
  return extractPage(html, 'https://example.invalid/', limit).text;
}

async function enrich(source: Source, signal: AbortSignal): Promise<Source> {
  try {
    const res = await fetch(source.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6_000)]), redirect: 'follow' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('text/html')) return source;
    const page = extractPage(await res.text(), res.url || source.url);
    return { ...source, excerpt: page.text, image: source.image ?? page.image };
  } catch {
    return source;
  }
}

export async function searchWeb(query: string, signal: AbortSignal): Promise<Source[]> {
  const settings = await getSettings();
  const attempts: (() => Promise<Omit<Source, 'n'>[]>)[] = [];
  if (settings.searchProvider === 'brave-api') attempts.push(() => searchBrave(query, signal));
  if (settings.searchProvider === 'searxng') attempts.push(() => searchSearx(settings, query, signal));
  attempts.push(() => searchDuckDuckGo(query, signal), () => searchBing(query, signal));

  let results: Source[] = [];
  for (const attempt of attempts) {
    try {
      results = number(await attempt());
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      results = [];
    }
    if (results.length) break;
  }
  const enriched = await Promise.all(results.slice(0, ENRICH_LIMIT).map((s) => enrich(s, signal)));
  return [...enriched, ...results.slice(ENRICH_LIMIT)];
}

// ---------------------------------------------------------------------------
// Images & videos tabs

async function wikimediaImages(query: string, signal: AbortSignal): Promise<MediaImage[]> {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search' +
    `&gsrnamespace=6&gsrlimit=16&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url&iiurlwidth=480`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as {
    query?: { pages?: Record<string, { title: string; imageinfo?: { url: string; thumburl?: string; descriptionurl: string }[] }> };
  };
  return Object.values(body.query?.pages ?? {})
    .map((p) => ({ p, info: p.imageinfo?.[0] }))
    .filter(({ info }) => info && /\.(jpe?g|png|webp|gif)$/i.test(info.url))
    .map(({ p, info }) => ({
      src: info!.url,
      thumbnail: info!.thumburl ?? info!.url,
      title: p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
      pageUrl: info!.descriptionurl,
    }));
}

export async function searchImages(query: string, sources: Source[], signal: AbortSignal): Promise<MediaImage[]> {
  const settings = await getSettings();
  const fromSources: MediaImage[] = sources
    .filter((s) => isHttp(s.image))
    .map((s) => ({ src: s.image!, thumbnail: s.image!, title: s.title, pageUrl: s.url }));

  let api: MediaImage[] = [];
  try {
    if (settings.searchProvider === 'brave-api') {
      const body = await braveFetch<{ results?: { title: string; url: string; thumbnail?: { src?: string }; properties?: { url?: string } }[] }>(
        'images/search',
        query,
        signal
      );
      api = (body?.results ?? [])
        .filter((r) => isHttp(r.properties?.url ?? r.thumbnail?.src))
        .map((r) => ({ src: r.properties?.url ?? r.thumbnail!.src!, thumbnail: r.thumbnail?.src ?? r.properties!.url!, title: r.title, pageUrl: r.url }));
    } else if (settings.searchProvider === 'searxng') {
      const body = await searxFetch<{ results?: { title: string; url: string; img_src?: string; thumbnail_src?: string }[] }>(settings, query, 'images', signal);
      api = (body?.results ?? [])
        .filter((r) => isHttp(r.img_src))
        .map((r) => ({ src: r.img_src!, thumbnail: r.thumbnail_src || r.img_src!, title: r.title, pageUrl: r.url }));
    }
    if (!api.length) api = await wikimediaImages(query, signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }
  const seen = new Set<string>();
  return [...fromSources, ...api].filter((i) => !seen.has(i.src) && seen.add(i.src)).slice(0, 24);
}

function youtubeId(url: string): string | null {
  return /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(url)?.[1] ?? null;
}

export async function searchVideos(query: string, sources: Source[], signal: AbortSignal): Promise<MediaVideo[]> {
  const settings = await getSettings();
  const fromSources: MediaVideo[] = sources
    .filter((s) => youtubeId(s.url) || /vimeo\.com\/\d+/.test(s.url))
    .map((s) => {
      const id = youtubeId(s.url);
      return { url: s.url, title: s.title, thumbnail: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : s.image, publisher: hostOf(s.url) };
    });
  let api: MediaVideo[] = [];
  try {
    if (settings.searchProvider === 'brave-api') {
      const body = await braveFetch<{
        results?: { title: string; url: string; thumbnail?: { src?: string }; video?: { duration?: string; creator?: string; publisher?: string }; meta_url?: { hostname?: string } }[];
      }>('videos/search', query, signal);
      api = (body?.results ?? []).map((r) => ({
        url: r.url,
        title: r.title,
        thumbnail: r.thumbnail?.src,
        publisher: r.video?.creator || r.video?.publisher || r.meta_url?.hostname,
        duration: r.video?.duration,
      }));
    } else if (settings.searchProvider === 'searxng') {
      const body = await searxFetch<{ results?: { title: string; url: string; thumbnail?: string; length?: string; author?: string }[] }>(settings, query, 'videos', signal);
      api = (body?.results ?? []).filter((r) => isHttp(r.url)).map((r) => ({ url: r.url, title: r.title, thumbnail: r.thumbnail, duration: r.length, publisher: r.author || hostOf(r.url) }));
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }
  const seen = new Set<string>();
  return [...fromSources, ...api].filter((v) => !seen.has(v.url) && seen.add(v.url)).slice(0, 20);
}

export function youtubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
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
