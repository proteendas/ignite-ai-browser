import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { OpenTab } from '@/lib/page';
import { faviconUrl, hostOf } from '@/lib/websearch';
import { PROVIDERS } from '@/shared/providers';
import type { AccountState, Attachment, ChatMode, EngineChoice, ProviderId, Settings } from '@/shared/types';
import { Icon } from '@/ui/icons';
import { Select, type SelectOption } from './controls';

export type ComposerMode = 'search' | 'chat' | 'docs';

/** Maps the composer mode to chat request options. */
export function modeToRequest(mode: ComposerMode): { web: boolean; mode: ChatMode } {
  return mode === 'search' ? { web: true, mode: 'general' } : mode === 'docs' ? { web: false, mode: 'grounded' } : { web: false, mode: 'general' };
}

export function engineOptions(
  settings: Settings,
  account: AccountState,
  keys: Partial<Record<string, string>>
): SelectOption<EngineChoice>[] {
  const opts: SelectOption<EngineChoice>[] = [
    {
      value: 'auto',
      label: 'Auto',
      icon: 'ignite',
      description: account.signedIn ? 'Your IgniteAI account' : 'Best configured local or cloud model',
    },
    {
      value: 'studio',
      label: 'IgniteAI Studio',
      icon: 'cloud-check',
      description: account.signedIn ? `Signed in as ${account.user?.email}` : 'Sign in to use your account',
      disabled: !account.signedIn,
    },
  ];
  for (const p of PROVIDERS) {
    const configured =
      p.kind === 'local' ? p.id !== 'custom' || Boolean(settings.providers.custom?.baseUrl) : Boolean(keys[p.id as ProviderId]);
    if (!configured) continue;
    opts.push({
      value: p.id,
      label: p.label,
      icon: p.kind === 'local' ? 'pc-display' : 'key',
      description: settings.providers[p.id]?.model || (p.kind === 'local' ? 'Local model' : 'Your API key'),
    });
  }
  return opts;
}

const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|scss|js|jsx|ts|tsx|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|sh|zsh|sql|ya?ml|toml|ini|env|log|tex|rst)$/i;
const MAX_FILE_BYTES = 1_000_000;
const MAX_FILES = 5;

export async function readAttachments(files: FileList | File[]): Promise<{ ok: Attachment[]; rejected: string[] }> {
  const ok: Attachment[] = [];
  const rejected: string[] = [];
  for (const f of Array.from(files).slice(0, MAX_FILES)) {
    if (!(TEXT_FILE.test(f.name) || f.type.startsWith('text/')) || f.size > MAX_FILE_BYTES) {
      rejected.push(f.name);
      continue;
    }
    ok.push({ name: f.name, text: await f.text() });
  }
  return { ok, rejected };
}

function ModeSwitch({ mode, onMode, showDocs, compact }: { mode: ComposerMode; onMode: (m: ComposerMode) => void; showDocs: boolean; compact: boolean }) {
  const items: { id: ComposerMode; label: string; icon: string; hint: string }[] = [
    { id: 'search', label: 'Search', icon: 'search', hint: 'Answer from live web sources, with citations' },
    { id: 'chat', label: 'Chat', icon: 'chat-dots', hint: 'Answer from the model only — no web search' },
  ];
  if (showDocs) items.push({ id: 'docs', label: compact ? 'Docs' : 'Documents', icon: 'file-earmark-text', hint: 'Answer from documents in your IgniteAI account' });
  return (
    <div role="radiogroup" aria-label="Answer mode" className="inline-flex rounded-md border border-surface-3 bg-surface-2 p-0.5">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="radio"
          aria-checked={mode === it.id}
          title={it.hint}
          onClick={() => onMode(it.id)}
          className={`press focus-ignite inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-[12.5px] font-medium transition-colors ${
            mode === it.id ? 'segment-on' : 'text-content-muted hover:bg-surface-3 hover:text-content'
          }`}
        >
          <Icon name={it.icon} className="text-[13px]" />
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Open tabs that can be attached as context with @. */
export interface TabContext {
  available: OpenTab[];
  selected: OpenTab[];
  onChange: (selected: OpenTab[]) => void;
}

function TabPicker({
  tabs,
  query,
  onPick,
  onClose,
}: {
  tabs: TabContext;
  query: string;
  onPick: (t: OpenTab) => void;
  onClose: () => void;
}) {
  const [active, setActive] = useState(0);
  const list = useMemo(() => {
    const q = query.toLowerCase();
    return tabs.available
      .filter((t) => !tabs.selected.some((s) => s.id === t.id))
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))
      .slice(0, 8);
  }, [tabs, query]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(list.length - 1, a + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if ((e.key === 'Enter' || e.key === 'Tab') && list[active]) {
        e.preventDefault();
        e.stopPropagation();
        onPick(list[active]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [list, active, onPick, onClose]);

  return (
    <div role="listbox" aria-label="Attach an open tab" className="absolute bottom-[calc(100%+8px)] left-0 z-50 w-[min(420px,100%)] animate-fade-up rounded-xl bg-surface-1 p-1 shadow-[0_0_0_1px_rgb(var(--c-line)/0.1),var(--shadow-pop)]">
      <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[11.5px] font-medium text-content-muted">
        <Icon name="tabs" /> Attach an open tab
      </div>
      {list.length === 0 ? (
        <div className="px-2.5 py-3 text-[12.5px] text-content-muted">{tabs.available.length ? 'No matching tabs.' : 'Open a website in another tab to use it as context.'}</div>
      ) : (
        list.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(t);
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${i === active ? 'bg-content/[0.08]' : ''}`}
          >
            <img src={faviconUrl(t.url, 16)} alt="" className="h-4 w-4 shrink-0 rounded-sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] text-content">{t.title}</span>
              <span className="block truncate text-[11px] text-content-muted">{hostOf(t.url)}</span>
            </span>
          </button>
        ))
      )}
    </div>
  );
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming,
  placeholder,
  variant,
  engine,
  engines,
  onEngine,
  mode,
  onMode,
  showDocs,
  attachments = [],
  onAttach,
  onRemoveAttachment,
  leading,
  autoFocus,
  tabs,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  streaming: boolean;
  placeholder: string;
  variant: 'hero' | 'dock' | 'panel';
  engine: EngineChoice;
  engines: SelectOption<EngineChoice>[];
  onEngine: (e: EngineChoice) => void;
  mode: ComposerMode;
  onMode: (m: ComposerMode) => void;
  showDocs: boolean;
  attachments?: Attachment[];
  onAttach?: (files: FileList) => void;
  onRemoveAttachment?: (name: string) => void;
  leading?: ReactNode;
  autoFocus?: boolean;
  tabs?: TabContext;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hero = variant === 'hero';
  const panel = variant === 'panel';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(hero ? 240 : 180, el.scrollHeight)}px`;
  }, [value, hero]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const canSend = value.trim().length > 0 && !streaming;
  // @-mention: the "@…" being typed right before the caret, if any.
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const detectMention = (text: string, caret: number) => {
    const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
    setMention(m && tabs ? { start: caret - m[2].length - 1, query: m[2] } : null);
  };
  const pickTab = (t: OpenTab) => {
    if (!tabs) return;
    tabs.onChange([...tabs.selected, t]);
    if (mention) {
      const caret = mention.start + 1 + mention.query.length;
      onChange(value.slice(0, mention.start) + value.slice(caret));
    }
    setMention(null);
    setPickerOpen(false);
    ref.current?.focus();
  };
  const showPicker = Boolean(tabs) && (pickerOpen || mention !== null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit();
      }}
      onDragOver={(e) => onAttach && e.preventDefault()}
      onDrop={(e) => {
        if (!onAttach || !e.dataTransfer.files.length) return;
        e.preventDefault();
        onAttach(e.dataTransfer.files);
      }}
      className={`glass relative w-full rounded-lg ${hero ? 'p-3' : 'p-2.5'}`}
    >
      {showPicker && tabs && (
        <TabPicker
          tabs={tabs}
          query={mention?.query ?? ''}
          onPick={pickTab}
          onClose={() => {
            setMention(null);
            setPickerOpen(false);
          }}
        />
      )}
      {leading}
      {tabs && tabs.selected.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
          {tabs.selected.map((t) => (
            <span key={t.id} className="chip-on inline-flex max-w-[240px] items-center gap-1.5 rounded-lg py-1 pl-2 pr-1 text-[12px]">
              <img src={faviconUrl(t.url, 16)} alt="" className="h-3.5 w-3.5 rounded-sm" />
              <span className="truncate">{t.title}</span>
              <button
                type="button"
                aria-label={`Remove ${t.title}`}
                onClick={() => tabs.onChange(tabs.selected.filter((x) => x.id !== t.id))}
                className="focus-ignite inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-content/10"
              >
                <Icon name="x-lg" className="text-[11px]" />
              </button>
            </span>
          ))}
        </div>
      )}
      {attachments.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
          {attachments.map((a) => (
            <span key={a.name} className="glass-chip inline-flex items-center gap-1.5 rounded-lg py-1 pl-2 pr-1 text-[12px] text-content">
              <Icon name="file" className="text-content-muted" />
              <span className="max-w-[180px] truncate">{a.name}</span>
              <button
                type="button"
                aria-label={`Remove ${a.name}`}
                onClick={() => onRemoveAttachment?.(a.name)}
                className="focus-ignite inline-flex h-5 w-5 items-center justify-center rounded text-content-muted hover:bg-content/10 hover:text-content"
              >
                <Icon name="x-lg" className="text-[11px]" />
              </button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        rows={1}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value);
          detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={(e) => {
          if (showPicker && ['Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) return; // handled by the picker
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) onSubmit();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`block w-full resize-none bg-transparent px-2 text-content outline-none placeholder:text-content-muted/80 ${
          hero ? 'min-h-[52px] py-2 text-[16px] leading-relaxed' : 'min-h-[36px] py-1.5 text-[14px]'
        }`}
      />
      <div className="mt-1.5 flex items-center gap-1.5">
        {onAttach && (
          <>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onAttach(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Attach files"
              title="Attach text or code files"
              className="press focus-ignite inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[17px] text-content-muted hover:bg-content/[0.07] hover:text-content"
            >
              <Icon name="plus-lg" />
            </button>
          </>
        )}
        {tabs && (
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            aria-label="Attach open tabs"
            title="Attach open tabs as context (or type @)"
            className={`press focus-ignite inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[15px] ${
              pickerOpen ? 'selected' : 'text-content-muted hover:bg-content/[0.07] hover:text-content'
            }`}
          >
            <Icon name="at" />
          </button>
        )}
        <ModeSwitch mode={mode} onMode={onMode} showDocs={showDocs} compact={panel} />
        <div className="flex-1" />
        <Select bare size="sm" label="Model" value={engine} options={engines} onChange={onEngine} className={panel ? 'max-w-[92px]' : 'max-w-[170px]'} />
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            className="press focus-ignite inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-content px-3 text-[12.5px] font-medium text-base"
          >
            <Icon name="stop-fill" />
            {!panel && 'Stop'}
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            className={`press focus-ignite inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium ${panel ? 'w-8' : 'px-3.5'} ${
              canSend ? 'accent' : 'cursor-not-allowed bg-ignite/25 text-white/60'
            }`}
          >
            <Icon name="send" />
            {!panel && 'Send'}
          </button>
        )}
      </div>
    </form>
  );
}
