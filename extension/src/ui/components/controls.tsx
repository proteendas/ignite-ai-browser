import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/ui/icons';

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
    primary: 'accent',
    glass: 'glass-chip text-content',
    ghost: 'text-content-muted hover:text-content hover:bg-content/[0.06]',
    danger: 'glass-chip text-ignite-light',
  };
  const s = size === 'sm' ? 'h-8 px-3 text-[12.5px] gap-1.5' : 'h-9 px-3.5 text-[13px] gap-2';
  return (
    <button
      {...rest}
      className={`press focus-ignite inline-flex items-center justify-center whitespace-nowrap rounded-[10px] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${v[variant]} ${s} ${className}`}
    >
      {icon && <Icon name={icon} />}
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
      className={`press focus-ignite inline-flex h-8 w-8 items-center justify-center rounded-lg text-[16px] ${
        active ? 'selected' : 'text-content-muted hover:bg-content/[0.07] hover:text-content'
      } ${className}`}
    >
      <Icon name={icon} />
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
      className={`focus-ignite relative h-[24px] w-[42px] shrink-0 rounded-full transition-colors duration-200 ${
        checked ? 'bg-ignite' : 'bg-content/[0.16]'
      }`}
    >
      <span
        className={`absolute top-[2px] h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-all duration-200 ${
          checked ? 'left-[20px]' : 'left-[2px]'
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
  bare = false,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  label: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  className?: string;
  /** Borderless trigger (e.g. the model picker inside the composer). */
  bare?: boolean;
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
        className={`press focus-ignite inline-flex items-center justify-between gap-1.5 rounded-[10px] text-left ${
          bare ? 'text-content-muted hover:bg-content/[0.06] hover:text-content' : 'glass-chip text-content'
        } ${
          size === 'sm' ? 'h-8 px-2.5 text-[12.5px]' : 'h-9 px-3 text-[13px]'
        } ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {current?.icon && <Icon name={current.icon} className="text-content-muted" />}
          <span className="truncate">{current?.label ?? placeholder}</span>
        </span>
        <Icon name="chevron-down" className={`text-[13px] text-content-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className="glass glass-pop fixed z-[55] max-h-80 animate-fade-up overflow-auto rounded-xl p-1"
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
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] ${
                  o.disabled ? 'cursor-not-allowed opacity-40' : ''
                } ${i === active ? 'bg-content/[0.09]' : ''}`}
              >
                {o.icon && <Icon name={o.icon} className="mt-0.5 text-content-muted" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-content">{o.label}</span>
                  {o.description && <span className="block text-[11.5px] text-content-muted">{o.description}</span>}
                </span>
                {o.value === value && <Icon name="check2" className="mt-0.5 text-content" />}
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
      <label htmlFor={htmlFor} className="text-[12.5px] font-medium text-content">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11.5px] leading-relaxed text-content-muted">{hint}</p>}
    </div>
  );
}

export const inputClass =
  'field h-9 w-full rounded-[10px] px-3 text-[13px] text-content placeholder:text-content-muted/70 outline-none';

export interface MenuItem {
  icon: string;
  label: string;
  onSelect: () => void | Promise<void>;
  danger?: boolean;
  hidden?: boolean;
}

/**
 * Popover menu (the "…" and Share menus). Portalled + fixed so it is never
 * clipped by scroll containers; closes on outside click, Escape or selection.
 */
export function Menu({
  items,
  label,
  align = 'end',
  trigger,
}: {
  items: MenuItem[];
  label: string;
  align?: 'start' | 'end';
  trigger: (props: { open: boolean; toggle: () => void; ref: React.RefObject<HTMLButtonElement | null> }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; up: boolean }>({ top: 0, up: false });
  const ref = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const visible = items.filter((i) => !i.hidden);

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const height = visible.length * 34 + 10;
    const up = window.innerHeight - r.bottom < height + 12;
    setPos({
      top: up ? r.top - 6 : r.bottom + 6,
      up,
      ...(align === 'end' ? { right: window.innerWidth - r.right } : { left: r.left }),
    });
  }, [open, align, visible.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      {trigger({ open, toggle: () => setOpen((o) => !o), ref })}
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            className="glass glass-pop fixed z-[60] min-w-[200px] animate-fade-up rounded-xl p-1"
            style={{
              left: pos.left,
              right: pos.right,
              ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            }}
          >
            {visible.map((item) => (
              <button
                key={item.label}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void item.onSelect();
                }}
                className={`focus-ignite flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] hover:bg-content/[0.07] ${
                  item.danger ? 'text-ignite-light' : 'text-content'
                }`}
              >
                <Icon name={item.icon} className={`text-[15px] ${item.danger ? '' : 'text-content-muted'}`} />
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
