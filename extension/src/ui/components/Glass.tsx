import type { ReactNode } from 'react';
import { Icon } from '@/ui/icons';

export { IgniteMark } from '@/ui/icons';

/** Flat page background with a faint top light — glass surfaces float over it. */
export function Backdrop() {
  return <div className="backdrop" aria-hidden="true" />;
}

/** The IgniteAI Studio logo, rendered from its SVG (crisp at any size, transparent corners). */
export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="./icons/logo.svg"
      width={size}
      height={size}
      alt="IgniteAI"
      className={`shrink-0 select-none ${className}`}
      draggable={false}
    />
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <Icon name="spinner" className={`animate-spin ${className}`} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
