import { memo, useMemo, useState, type MouseEvent } from 'react';
import { renderMarkdown } from '@/lib/markdown';
import { faviconUrl, hostOf } from '@/lib/websearch';
import type { ChatMessageView, Source } from '@/shared/types';
import { Icon, IgniteMark } from '@/ui/icons';
import { Menu } from './controls';

export const Markdown = memo(function Markdown({ text, sources, streaming }: { text: string; sources?: Source[]; streaming?: boolean }) {
  const html = useMemo(() => renderMarkdown(text, sources), [text, sources]);
  // Code-block Copy buttons are plain HTML from the renderer; handle them by delegation.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
    if (!btn) return;
    const code = btn.closest('.codeblock')?.querySelector('code')?.textContent ?? '';
    void navigator.clipboard.writeText(code).then(() => {
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = 'Copy'), 1400);
    });
  };
  return <div className={`prose-ignite ${streaming ? 'caret' : ''}`} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
});

export function Favicons({ sources, max = 3 }: { sources: Source[]; max?: number }) {
  return (
    <span className="flex -space-x-1.5">
      {sources.slice(0, max).map((s) => (
        <img key={s.n} src={faviconUrl(s.url, 32)} alt="" className="h-4 w-4 rounded-full bg-surface-1 ring-2 ring-base" />
      ))}
    </span>
  );
}

/** Source list — used by the Sources panel and the Links tab. */
export function SourceList({ sources, dense = false }: { sources: Source[]; dense?: boolean }) {
  return (
    <ol className={dense ? 'space-y-0.5' : 'space-y-1'}>
      {sources.map((s) => (
        <li key={s.n}>
          <a
            href={s.url}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ignite group flex gap-3 rounded-xl px-2.5 py-2 hover:bg-content/[0.05]"
          >
            <img src={faviconUrl(s.url, 32)} alt="" className="mt-0.5 h-4 w-4 shrink-0 rounded" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-[11.5px] text-content-muted">
                <span className="truncate">{hostOf(s.url)}</span>
                <span className="text-content-muted/60">· {s.n}</span>
              </span>
              <span className="mt-0.5 line-clamp-2 block text-[13px] font-medium leading-snug text-content group-hover:underline group-hover:decoration-content/30 group-hover:underline-offset-2">
                {s.title}
              </span>
              {!dense && s.snippet && <span className="mt-1 line-clamp-2 block text-[12.5px] leading-relaxed text-content-muted">{s.snippet}</span>}
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

function ActionButton({ icon, label, onClick, active }: { icon: string; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`press focus-ignite inline-flex h-8 w-8 items-center justify-center rounded-lg text-[15px] hover:bg-content/[0.07] ${
        active ? 'text-content' : 'text-content-muted hover:text-content'
      }`}
    >
      <Icon name={icon} className={active ? 'fill-current' : ''} />
    </button>
  );
}

export interface MessageActions {
  onCopied?: (m: ChatMessageView) => void;
  onRate?: (m: ChatMessageView, rating: -1 | 1) => void;
  onRewrite?: () => void;
  onRelated?: (question: string) => void;
  onShowSources?: (sources: Source[]) => void;
  /** Hand this answer to the agent ("Act on this"). */
  onAct?: (question: string, answer: ChatMessageView) => void;
}

function answerAsMarkdown(m: ChatMessageView): string {
  const sources = m.sources?.length ? `\n\nSources:\n${m.sources.map((s) => `[${s.n}] ${s.title} — ${s.url}`).join('\n')}` : '';
  return `${m.content}${sources}`;
}

function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function AnswerActions({ answer, question, isLast, actions }: { answer: ChatMessageView; question: string; isLast: boolean; actions: MessageActions }) {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      actions.onCopied?.(answer);
      setTimeout(() => setCopied(false), 1400);
    });
  const sources = answer.sources ?? [];
  return (
    <div className="mt-4 flex items-center gap-0.5">
      <ActionButton icon={copied ? 'check2' : 'copy'} label={copied ? 'Copied' : 'Copy'} onClick={() => copy(answer.content)} />
      <Menu
        label="Share answer"
        align="start"
        items={[
          { icon: 'copy', label: 'Copy with sources', onSelect: () => copy(answerAsMarkdown(answer)) },
          { icon: 'download', label: 'Download as Markdown', onSelect: () => downloadText('igniteai-answer.md', answerAsMarkdown(answer)) },
        ]}
        trigger={({ toggle, ref }) => (
          <button
            ref={ref}
            onClick={toggle}
            aria-label="Share"
            title="Share"
            className="press focus-ignite inline-flex h-8 w-8 items-center justify-center rounded-lg text-[15px] text-content-muted hover:bg-content/[0.07] hover:text-content"
          >
            <Icon name="share" />
          </button>
        )}
      />
      {actions.onRate && (
        <>
          <ActionButton icon="thumbs-up" label="Good answer" active={answer.rating === 1} onClick={() => actions.onRate!(answer, 1)} />
          <ActionButton icon="thumbs-down" label="Bad answer" active={answer.rating === -1} onClick={() => actions.onRate!(answer, -1)} />
        </>
      )}
      {isLast && actions.onRewrite && <ActionButton icon="rewrite" label="Rewrite" onClick={actions.onRewrite} />}
      {sources.length > 0 && (
        <button
          onClick={() => actions.onShowSources?.(sources)}
          className="press focus-ignite ml-1.5 inline-flex h-8 items-center gap-2 rounded-lg px-2 text-[12.5px] text-content-muted hover:bg-content/[0.07] hover:text-content"
        >
          <Favicons sources={sources} />
          {sources.length} source{sources.length === 1 ? '' : 's'}
        </button>
      )}
      {actions.onAct && (
        <button
          onClick={() => actions.onAct!(question, answer)}
          title="Hand this to the agent to do it in your browser"
          className="press focus-ignite ml-1.5 inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-content-muted hover:bg-content/[0.07] hover:text-content"
        >
          <Icon name="magic" className="text-[14px]" /> Act on this
        </button>
      )}
      <span className="ml-auto truncate pl-3 text-[11.5px] text-content-muted/80">
        {answer.provider}
        {answer.model ? ` · ${answer.model}` : ''}
      </span>
    </div>
  );
}

function Related({ questions, onAsk }: { questions: string[]; onAsk: (q: string) => void }) {
  return (
    <div className="mt-6">
      <div className="mb-1 flex items-center gap-2 text-[13px] font-medium text-content">
        <Icon name="related" className="text-content-muted" /> Related
      </div>
      <ul className="divide-y divide-content/[0.07]">
        {questions.map((q) => (
          <li key={q}>
            <button
              onClick={() => onAsk(q)}
              className="focus-ignite group flex w-full items-center gap-3 py-2.5 text-left text-[14px] text-content/85 hover:text-content"
            >
              <span className="min-w-0 flex-1">{q}</span>
              <Icon name="plus-lg" className="text-[14px] text-content-muted opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Live progress: the steps an answer goes through, with the Ignite flame on the current one. */
function Thinking({ trail, status }: { trail: string[]; status: string | null }) {
  const steps = trail.length ? trail : [status ?? 'Thinking'];
  return (
    <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2 pt-1" aria-live="polite">
      {steps.map((step, i) => {
        const current = i === steps.length - 1;
        return (
          <li key={step} className="flex items-center gap-1.5">
            {i > 0 && <span className="h-px w-4 bg-content/15" aria-hidden="true" />}
            <span
              className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] ${
                current ? 'glass-chip text-content' : 'text-content-muted'
              }`}
            >
              {current ? <IgniteMark className="animate-pulse text-[13px] text-ignite" /> : <Icon name="check2" className="text-[13px] text-success" />}
              {step}
              {current && '…'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Perplexity-style thread: each question is a heading, followed by the
 * answer, an action row (copy · share · 👍/👎 · rewrite · sources) and, for
 * the latest answer, related follow-up questions.
 */
export function MessageList({
  messages,
  streaming,
  status,
  trail = [],
  compact = false,
  actions = {},
}: {
  messages: ChatMessageView[];
  streaming: boolean;
  status: string | null;
  trail?: string[];
  compact?: boolean;
  actions?: MessageActions;
}) {
  const turns: { user: ChatMessageView; answer?: ChatMessageView }[] = [];
  for (const m of messages) {
    if (m.role === 'user') turns.push({ user: m });
    else if (turns.length) turns[turns.length - 1].answer = m;
  }
  return (
    <div>
      {turns.map(({ user, answer }, i) => {
        const last = i === turns.length - 1;
        const isStreaming = last && streaming;
        const sources = answer?.sources ?? user.sources;
        return (
          <section
            key={user.id}
            className={`animate-fade-up ${i > 0 ? (compact ? 'mt-6 border-t border-content/[0.07] pt-6' : 'mt-10 border-t border-content/[0.07] pt-10') : ''}`}
          >
            <h2 className={`font-display font-semibold tracking-[-0.01em] text-content ${compact ? 'text-[15px] leading-snug' : 'text-[24px] leading-tight'}`}>
              {user.content}
            </h2>
            {(user.page || user.attachments?.length || user.tabs?.length) && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {user.tabs?.map((t) => (
                  <span key={t.url} className="glass-chip inline-flex max-w-[220px] items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-content-muted">
                    <img src={faviconUrl(t.url, 16)} alt="" className="h-3.5 w-3.5" />
                    <span className="truncate">{t.title || hostOf(t.url)}</span>
                  </span>
                ))}
                {user.page && (
                  <span className="glass-chip inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-content-muted">
                    <img src={faviconUrl(user.page.url, 16)} alt="" className="h-3.5 w-3.5" />
                    <span className="truncate">{user.page.title || hostOf(user.page.url)}</span>
                  </span>
                )}
                {user.attachments?.map((a) => (
                  <span key={a.name} className="glass-chip inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-content-muted">
                    <Icon name="file" /> {a.name}
                  </span>
                ))}
              </div>
            )}
            {compact && sources && sources.length > 0 && (
              <button
                onClick={() => actions.onShowSources?.(sources)}
                className="press focus-ignite glass-chip mt-3 inline-flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] text-content-muted"
              >
                <Favicons sources={sources} /> {sources.length} sources
              </button>
            )}
            <div className={compact ? 'mt-3' : 'mt-5'}>
              {answer?.content ? (
                <Markdown text={answer.content} sources={sources} streaming={isStreaming} />
              ) : isStreaming ? (
                <Thinking trail={trail} status={status} />
              ) : null}
              {answer?.content && !isStreaming && <AnswerActions answer={answer} question={user.content} isLast={last} actions={actions} />}
              {last && !isStreaming && answer?.related?.length && actions.onRelated ? (
                <Related questions={answer.related} onAsk={actions.onRelated} />
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export { downloadText };
