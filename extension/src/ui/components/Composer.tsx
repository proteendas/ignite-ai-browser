import { useEffect, useRef, type ReactNode } from 'react';
import { PROVIDERS } from '@/shared/providers';
import type { AccountState, ChatMode, EngineChoice, ProviderId, Settings } from '@/shared/types';
import { Select, type SelectOption } from './controls';

export function engineOptions(
  settings: Settings,
  account: AccountState,
  keys: Partial<Record<ProviderId, string>>
): SelectOption<EngineChoice>[] {
  const opts: SelectOption<EngineChoice>[] = [
    {
      value: 'auto',
      label: 'Auto',
      icon: 'bi-stars',
      description: account.signedIn ? 'Your IgniteAI account' : 'Best configured local or cloud model',
    },
    {
      value: 'studio',
      label: 'IgniteAI Studio',
      icon: 'bi-cloud-check',
      description: account.signedIn ? `Signed in as ${account.user?.email}` : 'Sign in to use your account',
      disabled: !account.signedIn,
    },
  ];
  for (const p of PROVIDERS) {
    const configured =
      p.kind === 'local' ? p.id !== 'custom' || Boolean(settings.providers.custom?.baseUrl) : Boolean(keys[p.id]);
    if (!configured) continue;
    opts.push({
      value: p.id,
      label: p.label,
      icon: p.kind === 'local' ? 'bi-pc-display' : 'bi-key',
      description: settings.providers[p.id]?.model || (p.kind === 'local' ? 'Local model' : 'Your API key'),
    });
  }
  return opts;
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
  web,
  onWeb,
  mode,
  onMode,
  showModes,
  leading,
  autoFocus,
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
  web: boolean;
  onWeb: (v: boolean) => void;
  mode?: ChatMode;
  onMode?: (m: ChatMode) => void;
  showModes?: boolean;
  leading?: ReactNode;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    const max = variant === 'hero' ? 240 : 180;
    el.style.height = `${Math.min(max, el.scrollHeight)}px`;
  }, [value, variant]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const hero = variant === 'hero';
  const canSend = value.trim().length > 0 && !streaming;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit();
      }}
      className={`glass glass-refract w-full ${hero ? 'rounded-[28px] p-3' : 'rounded-[22px] p-2.5'}`}
    >
      <div className="relative z-[2]">
        {leading}
        <textarea
          ref={ref}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className={`block w-full resize-none bg-transparent px-2.5 text-content outline-none placeholder:text-content-muted/80 ${
            hero ? 'min-h-[56px] py-2.5 text-[17px] leading-relaxed' : 'min-h-[40px] py-2 text-[14.5px]'
          }`}
        />
        <div className="mt-1.5 flex items-center gap-1.5">
          <Select
            size="sm"
            label="AI engine"
            value={engine}
            options={engines}
            onChange={onEngine}
            className="max-w-[46%] !rounded-full"
          />
          {showModes && onMode ? (
            <button
              type="button"
              onClick={() => onMode(mode === 'grounded' ? 'general' : 'grounded')}
              aria-pressed={mode === 'grounded'}
              title="Answer from the documents in your IgniteAI account"
              className={`liquid-press focus-ignite inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${
                mode === 'grounded' ? 'nav-active text-ignite-light' : 'glass-chip text-content-muted hover:text-content'
              }`}
            >
              <i className="bi bi-file-earmark-text" aria-hidden="true" />
              {variant === 'panel' ? 'Docs' : 'Documents'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onWeb(!web)}
            aria-pressed={web}
            disabled={mode === 'grounded'}
            title="Search the web and cite sources"
            className={`liquid-press focus-ignite inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium disabled:opacity-40 ${
              web && mode !== 'grounded' ? 'nav-active text-ignite-light' : 'glass-chip text-content-muted hover:text-content'
            }`}
          >
            <i className="bi bi-globe2" aria-hidden="true" />
            Web
          </button>
          <div className="flex-1" />
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="liquid-press focus-ignite glass-chip inline-flex h-9 w-9 items-center justify-center rounded-full text-content"
            >
              <i className="bi bi-stop-fill" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send"
              className="liquid-press focus-ignite glass-ember inline-flex h-9 w-9 items-center justify-center rounded-full text-[15px]"
            >
              <i className="bi bi-arrow-up" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
