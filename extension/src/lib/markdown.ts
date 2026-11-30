import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { Marked, type Tokens } from 'marked';
import type { Source } from '@/shared/types';

/**
 * Model output → sanitized HTML. Everything a model writes is untrusted and
 * these pages hold privileged extension APIs, so the HTML always goes through
 * DOMPurify (the extension CSP also forbids inline script).
 *
 * GitHub-flavoured Markdown: tables, task lists, strikethrough, autolinks;
 * fenced code gets a language label, a Copy button (wired up by <Markdown/>)
 * and syntax highlighting; inline citations [n] become source chips.
 */

const LANGUAGES = {
  bash, cpp, csharp, css, diff, dockerfile, go, java, javascript, json, kotlin,
  markdown, php, python, ruby, rust, sql, swift, typescript, xml, yaml,
};
for (const [name, lang] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, lang);
const ALIASES: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', sh: 'bash',
  shell: 'bash', zsh: 'bash', html: 'xml', svg: 'xml', yml: 'yaml', md: 'markdown', 'c++': 'cpp', cs: 'csharp',
  rb: 'ruby', rs: 'rust', kt: 'kotlin', golang: 'go',
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const marked = new Marked({ gfm: true, breaks: false });
marked.use({
  renderer: {
    code({ text, lang }: Tokens.Code): string {
      const raw = (lang ?? '').trim().split(/\s+/)[0].toLowerCase();
      const language = ALIASES[raw] ?? raw;
      let body: string;
      if (language && hljs.getLanguage(language)) {
        body = hljs.highlight(text, { language, ignoreIllegals: true }).value;
      } else {
        body = escapeHtml(text);
      }
      const label = raw || 'text';
      return (
        `<div class="codeblock"><div class="codeblock-bar"><span>${escapeHtml(label)}</span>` +
        `<button type="button" class="codeblock-copy" data-copy="1">Copy</button></div>` +
        `<pre><code class="hljs">${body}</code></pre></div>`
      );
    },
    table(token: Tokens.Table): string {
      // Let marked build the table, then wrap it so wide tables scroll instead of overflowing.
      const head = token.header.map((c) => `<th${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</th>`).join('');
      const rows = token.rows
        .map((r) => `<tr>${r.map((c) => `<td${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</td>`).join('')}</tr>`)
        .join('');
      return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    },
  },
});

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// [n] not preceded by a word char and not followed by "(" or ":" — avoids
// markdown links, footnote definitions and array indexing like a[1]. Adjacent
// citations ([1][2]) are allowed.
const CITE = /(?<![\w\\])\[(\d{1,2})\](?![(:])/g;

export function renderMarkdown(text: string, sources?: Source[]): string {
  const byN = new Map((sources ?? []).map((s) => [s.n, s]));
  // Don't turn [1] inside fenced code into a citation.
  const parts = text.split(/(```[\s\S]*?(?:```|$))/g);
  const withCites = byN.size
    ? parts
        .map((part) =>
          part.startsWith('```')
            ? part
            : part.replace(CITE, (whole, n: string) => {
                const s = byN.get(Number(n));
                if (!s) return whole;
                return `<a class="cite" href="${encodeURI(s.url)}" title="${escapeHtml(s.title)}">${n}</a>`;
              })
        )
        .join('')
    : text;
  const html = marked.parse(withCites, { async: false }) as string;
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'data-copy'] });
}
