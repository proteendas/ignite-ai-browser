import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { Source } from '@/shared/types';

/**
 * Model output → sanitized HTML. Everything a model writes is untrusted, and
 * these pages hold privileged extension APIs, so the HTML always goes through
 * DOMPurify (and the extension CSP forbids inline script as a second layer).
 * Inline citations like [2] become chips linking to the cited source.
 */

marked.setOptions({ gfm: true, breaks: false });

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// [n] not preceded by a word char / bracket and not followed by "(" or ":" —
// avoids markdown links, footnote definitions and array indexing in prose.
const CITE = /(?<![\w\]\\])\[(\d{1,2})\](?![(:])/g;

export function renderMarkdown(text: string, sources?: Source[]): string {
  const byN = new Map((sources ?? []).map((s) => [s.n, s]));
  const withCites = byN.size
    ? text.replace(CITE, (whole, n: string) => {
        const s = byN.get(Number(n));
        if (!s) return whole;
        const title = s.title.replace(/"/g, '&quot;');
        return `<a class="cite" href="${encodeURI(s.url)}" title="${title}">${n}</a>`;
      })
    : text;
  const html = marked.parse(withCites, { async: false }) as string;
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}
