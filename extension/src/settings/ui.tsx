import type { ReactNode } from 'react';

export function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-1">
      <h1 className="font-display text-[28px] font-bold tracking-[-0.025em] text-content">{title}</h1>
      <p className="mt-1 max-w-2xl text-[14px] text-content-muted">{subtitle}</p>
    </div>
  );
}

export function Card({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-[24px] p-5 ${className}`}>
      <div className="relative z-[2]">
        {(title || action) && (
          <div className="mb-4 flex items-center gap-3">
            {title && <h2 className="flex-1 text-[14.5px] font-semibold text-content">{title}</h2>}
            {action}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

export function Row({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4 border-b border-content/[0.07] py-3.5 last:border-0 last:pb-0 first:pt-0">
      <div className="min-w-[220px] flex-1">
        <div className="text-[13.5px] font-medium text-content">{label}</div>
        {description && <div className="mt-0.5 text-[12px] leading-relaxed text-content-muted">{description}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function Segment<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="glass-chip inline-flex rounded-full p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`focus-ignite inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold transition-all duration-300 ${
            value === o.value ? 'glass-ember' : 'text-content-muted hover:text-content'
          }`}
        >
          {o.icon && <i className={`bi ${o.icon}`} aria-hidden="true" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
