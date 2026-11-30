import { memo, useMemo, useState } from 'react';
import { renderMarkdown } from '@/lib/markdown';
import { faviconUrl, hostOf } from '@/lib/websearch';
import type { ChatMessageView, Source } from '@/shared/types';
import { Logo } from './Glass';

export const Markdown = memo(function Markdown({ text, sources, streaming }: { text: string; sources?: Source[]; streaming?: boolean }) {
  const html = useMemo(() => renderMarkdown(text, sources), [text, sources]);
  return <div className={`prose-ignite ${streaming ? 'caret' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
});

export function SourceCards({ sources, compact = false }: { sources: Source[]; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? sources : sources.slice(0, compact ? 3 : 4);
  return (
    <div className="animate-fade-up">
      <div className="mb-2 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-content-muted">
        <i className="bi bi-globe2" aria-hidden="true" /> Sources
      </div>
      <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-2 lg:grid-cols-4'}`}>
        {shown.map((s) => (
          <a
            key={s.n}
            href={s.url}
            target="_blank"
            rel="noopener noreferrer"
            className="glass-chip liquid-press focus-ignite group flex min-h-[64px] flex-col justify-between gap-2 rounded-2xl px-3 py-2.5"
            title={s.title}
          >
            <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-content">{s.title}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-content-muted">
              <img src={faviconUrl(s.url, 16)} alt="" className="h-3.5 w-3.5 rounded-sm" />
              <span className="truncate">{hostOf(s.url)}</span>
              <span className="ml-auto rounded-full bg-content/10 px-1.5 text-[10px] font-semibold">{s.n}</span>
            </span>
          </a>
        ))}
        {sources.length > shown.length && (
          <button
            onClick={() => setAll(true)}
            className="glass-chip liquid-press focus-ignite flex min-h-[64px] items-center justify-center gap-2 rounded-2xl px-3 text-[12.5px] text-content-muted"
          >
            <span className="flex -space-x-1">
              {sources.slice(shown.length, shown.length + 3).map((s) => (
                <img key={s.n} src={faviconUrl(s.url, 16)} alt="" className="h-4 w-4 rounded-full ring-2 ring-base" />
              ))}
            </span>
            +{sources.length - shown.length} more
          </button>
        )}
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      className="focus-ignite inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-content-muted hover:bg-content/[0.08] hover:text-content"
      aria-label="Copy answer"
    >
      <i className={`bi ${done ? 'bi-check2' : 'bi-copy'}`} aria-hidden="true" />
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/**
 * Perplexity-style thread: each user turn is a heading, followed by its
 * sources and the streamed answer.
 */
export function MessageList({
  messages,
  streaming,
  status,
  compact = false,
}: {
  messages: ChatMessageView[];
  streaming: boolean;
  status: string | null;
  compact?: boolean;
}) {
  const turns: { user: ChatMessageView; answer?: ChatMessageView }[] = [];
  for (const m of messages) {
    if (m.role === 'user') turns.push({ user: m });
    else if (turns.length) turns[turns.length - 1].answer = m;
  }
  return (
    <div className={compact ? 'space-y-7' : 'space-y-12'}>
      {turns.map(({ user, answer }, i) => {
        const last = i === turns.length - 1;
        const isStreaming = last && streaming;
        const sources = answer?.sources ?? user.sources;
        return (
          <section key={user.id} className="animate-fade-up">
            <h2
              className={`font-display font-semibold tracking-[-0.015em] text-content ${
                compact ? 'text-[15.5px] leading-snug' : 'text-[26px] leading-tight'
              }`}
            >
              {user.content}
            </h2>
            {user.page && (
              <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-content/[0.06] px-2.5 py-1 text-[11.5px] text-content-muted">
                <img src={faviconUrl(user.page.url, 16)} alt="" className="h-3.5 w-3.5" />
                <span className="truncate">{user.page.title || hostOf(user.page.url)}</span>
              </div>
            )}
            {sources && sources.length > 0 && (
              <div className={compact ? 'mt-3' : 'mt-5'}>
                <SourceCards sources={sources} compact={compact} />
              </div>
            )}
            <div className={compact ? 'mt-3' : 'mt-6'}>
              <div className="mb-2 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-content-muted">
                <Logo size={14} /> Answer
              </div>
              {answer?.content ? (
                <Markdown text={answer.content} sources={sources} streaming={isStreaming} />
              ) : isStreaming ? (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2 text-[13px] text-content-muted">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ignite opacity-60" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-ignite" />
                    </span>
                    {status ?? 'Thinking'}…
                  </div>
                  {[92, 78, 64].map((w) => (
                    <div
                      key={w}
                      className="h-3 animate-shimmer rounded-full bg-[linear-gradient(90deg,rgb(var(--c-content)/0.06),rgb(var(--c-content)/0.14),rgb(var(--c-content)/0.06))] bg-[length:200%_100%]"
                      style={{ width: `${w}%` }}
                    />
                  ))}
                </div>
              ) : null}
              {answer?.content && !isStreaming && (
                <div className="mt-3 flex items-center gap-1">
                  <CopyButton text={answer.content} />
                  {answer.provider && (
                    <span className="ml-1 truncate text-[11px] text-content-muted">
                      {answer.provider}
                      {answer.model ? ` · ${answer.model}` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
