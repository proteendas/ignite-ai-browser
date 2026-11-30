import type { ReactNode } from 'react';

/** Drifting red/ember light behind the glass — what the glass refracts. */
export function EmberField({ intensity = 1 }: { intensity?: number }) {
  return (
    <div className="ember-field" aria-hidden="true">
      <span
        className="animate-ember-drift"
        style={{
          width: '52vmax',
          height: '52vmax',
          left: '-14vmax',
          top: '-18vmax',
          background: `radial-gradient(circle, rgb(237 21 21 / ${0.42 * intensity}), transparent 65%)`,
        }}
      />
      <span
        className="animate-ember-drift-slow"
        style={{
          width: '44vmax',
          height: '44vmax',
          right: '-12vmax',
          bottom: '-16vmax',
          background: `radial-gradient(circle, rgb(255 77 77 / ${0.3 * intensity}), transparent 62%)`,
        }}
      />
      <span
        className="animate-ember-drift"
        style={{
          width: '30vmax',
          height: '30vmax',
          left: '42%',
          top: '38%',
          animationDelay: '-9s',
          background: `radial-gradient(circle, rgb(179 15 15 / ${0.26 * intensity}), transparent 60%)`,
        }}
      />
    </div>
  );
}

export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="./icons/icon-128.png"
      width={size}
      height={size}
      alt="IgniteAI"
      className={`select-none drop-shadow-[0_6px_14px_rgba(237,21,21,0.35)] ${className}`}
      style={{ borderRadius: size * 0.22 }}
      draggable={false}
    />
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <i className={`bi bi-arrow-repeat inline-block animate-spin ${className}`} aria-hidden="true" />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="glass-chip rounded-md px-1.5 py-0.5 font-mono text-[10.5px] text-content-muted">{children}</kbd>
  );
}
