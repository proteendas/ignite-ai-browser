import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Variant = 'primary' | 'glass' | 'ghost' | 'danger';

export function Button({
  variant = 'glass',
  size = 'md',
  icon,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: string }) {
  const v: Record<Variant, string> = {
    primary: 'glass-ember',
    glass: 'glass-chip text-content hover:bg-content/10',
    ghost: 'text-content-muted hover:text-content hover:bg-content/[0.07]',
    danger: 'text-ignite-light hover:bg-ignite/15 glass-chip',
  };
  const s = size === 'sm' ? 'h-8 px-3 text-[12.5px] gap-1.5' : 'h-10 px-4 text-[13.5px] gap-2';
  return (
    <button
      {...rest}
      className={`liquid-press focus-ignite inline-flex items-center justify-center whitespace-nowrap rounded-full font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${v[variant]} ${s} ${className}`}
    >
      {icon && <i className={`bi ${icon}`} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  active,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; active?: boolean }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={`liquid-press focus-ignite inline-flex h-9 w-9 items-center justify-center rounded-full text-[15px] ${
        active ? 'nav-active text-ignite-light' : 'text-content-muted hover:bg-content/[0.08] hover:text-content'
      } ${className}`}
    >
      <i className={`bi ${icon}`} aria-hidden="true" />
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`focus-ignite relative h-[26px] w-[46px] shrink-0 rounded-full transition-colors duration-300 ${
        checked ? 'bg-ignite shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]' : 'bg-content/15'
      }`}
    >
      <span
        className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-all duration-300 ease-spring ${
          checked ? 'left-[23px] w-5' : 'left-[3px]'
        }`}
      />
    </button>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: string;
  description?: string;
  disabled?: boolean;
}

/**
 * Themed dropdown — like the studio, never the native <select> (its OS chrome
 * ignores theme tokens). The menu is portalled and fixed-positioned so it is
 * never clipped, and flips above the trigger when space runs out.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  placeholder = 'Select…',
  size = 'md',
  className = '',
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  label: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean }>({ left: 0, top: 0, width: 0, up: false });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value);

  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const want = Math.min(320, options.length * 44 + 12);
    const up = window.innerHeight - r.bottom < want + 12 && r.top > want;
    setPos({ left: r.left, top: up ? r.top - 6 : r.bottom + 6, width: Math.max(r.width, 200), up });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    const onScroll = () => place();
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!listRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (o: SelectOption<T> | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(options.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) {
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        className={`liquid-press focus-ignite glass-chip inline-flex items-center justify-between gap-2 rounded-xl text-left text-content ${
          size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-10 px-3.5 text-[13.5px]'
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {current?.icon && <i className={`bi ${current.icon} text-content-muted`} aria-hidden="true" />}
          <span className="truncate">{current?.label ?? placeholder}</span>
        </span>
        <i className={`bi bi-chevron-down text-[11px] text-content-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className="glass fixed z-[55] max-h-80 animate-fade-up overflow-auto rounded-2xl p-1.5"
            style={{
              left: pos.left,
              width: pos.width,
              ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            }}
          >
            {options.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(o);
                }}
                className={`relative z-[2] flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-[13px] ${
                  o.disabled ? 'cursor-not-allowed opacity-40' : ''
                } ${i === active ? 'bg-content/[0.09]' : ''}`}
              >
                {o.icon && <i className={`bi ${o.icon} mt-0.5 text-content-muted`} aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-content">{o.label}</span>
                  {o.description && <span className="block text-[11.5px] text-content-muted">{o.description}</span>}
                </span>
                {o.value === value && <i className="bi bi-check2 mt-0.5 text-ignite-light" aria-hidden="true" />}
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[12.5px] font-semibold text-content">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11.5px] leading-relaxed text-content-muted">{hint}</p>}
    </div>
  );
}

export const inputClass =
  'focus-ignite glass-chip h-10 w-full rounded-xl px-3.5 text-[13.5px] text-content placeholder:text-content-muted/70 outline-none';
