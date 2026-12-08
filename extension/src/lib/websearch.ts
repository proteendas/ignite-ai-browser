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
// Query shaping and result checks

const STOP_WORDS = new Set(
  'the a an and or of in on at to for from by with about into over under is are was were be been being do does did what who whom whose which when where why how this that these those it its i me my we our you your he she they them their there here than then can could would should will shall may might must please tell explain give show find search look up any some much many more most very just also not no yes one two three short sentence sentences word words answer reply briefly using page'.split(
    ' '
  )
);

/**
 * Turns a chat message into a search-engine query: drops answer-format
 * framing ("In one short sentence:", "Answer in five words.", "Using this
 * page:") and filler, so the engine searches for the subject itself.
 */
export function searchQueryFrom(message: string): string {
  let q = message.replace(/\s+/g, ' ').trim();
  // An answer-format instruction before a colon: "In one short sentence: …", "Using this page: …".
  q = q.replace(/^(?:in|using|based on|from|with|answer|reply|briefly|quick(?:ly)?|tl;?dr|eli5|summary|short answer)\b[^:?]{0,40}:\s+/i, '');
  // …and the same tucked at the end: ", in one sentence", "in 5 words", ", briefly".
  q = q.replace(/,?\s+(?:in (?:one|a|two|three|\d+) (?:short )?(?:sentences?|words?|lines?|paragraphs?)|briefly)\s*([?!.]*)$/i, '$1');
  // Trailing format instructions: "… Answer in five words." / "Keep it brief."
  q = q.replace(/([.?!])\s+(?:answer|reply|respond|keep it|be brief|use)\b[^.?!]*[.?!]?\s*$/i, '$1');
  q = q.replace(/^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:tell me|explain|search (?:the web )?for|look up|find out|find)\s+/i, '');
  q = q.replace(/[?!.\s]+$/, '');
  const words = q.split(' ');
  if (words.length > 16) q = words.slice(0, 16).join(' ');
  return q || message.slice(0, 120);
}

function keyTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u))].filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Keyless engines sometimes answer automated requests with unrelated pages
 * (bot mitigation) — keep only results that mention the query's subject.
 */
function relevantTo(query: string, results: Omit<Source, 'n'>[]): Omit<Source, 'n'>[] {
  const terms = keyTerms(query);
  if (!terms.length) return results;
  return results.filter((r) => {
    const hay = `${r.title} ${r.snippet} ${r.url}`.toLowerCase();
    return terms.some((t) => hay.includes(t));
  });
}

// ---------------------------------------------------------------------------
// Web search backends


/**
 * Parses a fetched page without its inline event handlers. Nothing in a
 * DOMParser document ever runs, but Chrome still reports every on*="…"
 * attribute as a CSP violation of the extension page; stripping them first
 * keeps search and page reading quiet.
 */
function parseHtml(html: string): Document {
  const inert = html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  return new DOMParser().parseFromString(inert, 'text/html');
}

async function searchDuckDuckGo(query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ q: query, kl: 'wt-wt' }).toString(),
    signal,
  });
  // 202 = DuckDuckGo's "are you a robot" page, not results.
  if (res.status !== 200) return [];
  const doc = parseHtml(await res.text());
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
  const doc = parseHtml(await res.text());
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
  const doc = parseHtml(html);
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
  if (source.excerpt) return source;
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

/** Wikipedia's open search API: always available, never bot-blocked; intros come back as excerpts. */
async function searchWikipedia(query: string, signal: AbortSignal): Promise<Omit<Source, 'n'>[]> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=6' +
    `&gsrsearch=${encodeURIComponent(query)}&prop=extracts|info&exintro=1&explaintext=1&exlimit=6&inprop=url`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as {
    query?: { pages?: Record<string, { index: number; title: string; fullurl: string; extract?: string }> };
  };
  return Object.values(body.query?.pages ?? {})
    .sort((a, b) => a.index - b.index)
    .filter((p) => p.extract && !/may refer to:?$/.test(p.extract.trim()))
    .map((p) => ({
      title: `${p.title} — Wikipedia`,
      url: p.fullurl,
      snippet: p.extract!.replace(/\s+/g, ' ').slice(0, 280),
      excerpt: p.extract!.slice(0, EXCERPT_CHARS),
    }));
}

export async function searchWeb(message: string, signal: AbortSignal): Promise<Source[]> {
  const settings = await getSettings();
  const query = searchQueryFrom(message);
  const attempts: (() => Promise<Omit<Source, 'n'>[]>)[] = [];
  if (settings.searchProvider === 'brave-api') attempts.push(() => searchBrave(query, signal));
  if (settings.searchProvider === 'searxng') attempts.push(() => searchSearx(settings, query, signal));
  attempts.push(
    () => searchDuckDuckGo(query, signal),
    () => searchBing(query, signal),
    () => searchWikipedia(query, signal)
  );

  let results: Source[] = [];
  for (const attempt of attempts) {
    try {
      results = number(relevantTo(query, await attempt()));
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
