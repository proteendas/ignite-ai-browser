import type { ReactNode } from 'react';
import { Icon } from '@/ui/icons';

export function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-1">
      <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-content">{title}</h1>
      <p className="mt-1 max-w-2xl text-[13.5px] text-content-muted">{subtitle}</p>
    </div>
  );
}

/** Red title icons, as on IgniteAI Studio's settings cards. */
const CARD_ICONS: Record<string, string> = {
  'What syncs': 'arrow-repeat',
  'IgniteAI Studio server': 'cloud',
  'Local models': 'pc-display',
  'Cloud providers': 'cloud',
  'Run without asking': 'shield-check',
  'How your data is handled': 'lock',
};

export function Card({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title?: string;
  icon?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const glyph = icon ?? (title ? CARD_ICONS[title] : undefined);
  return (
    <section className={`panel rounded-lg p-6 ${className}`}>
      <div>
        {(title || action) && (
          <div className="mb-4 flex items-center gap-2.5">
            {glyph && <Icon name={glyph} className="text-[17px] text-ignite" />}
            {title && <h2 className="flex-1 text-[14px] font-semibold text-content">{title}</h2>}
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
    <div className="flex flex-wrap items-center gap-4 border-b border-surface-3 py-3.5 last:border-0 last:pb-0 first:pt-0">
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
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-surface-3 bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`focus-ignite inline-flex h-7 items-center gap-1.5 rounded px-3 text-[12.5px] font-medium transition-colors ${
            value === o.value ? 'segment-on' : 'text-content-muted hover:bg-surface-3 hover:text-content'
          }`}
        >
          {o.icon && <Icon name={o.icon} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
