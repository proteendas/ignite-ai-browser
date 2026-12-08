/**
 * Mirrors IgniteAI Studio's token system (ai-rag/tailwind.config.ts): colours
 * are RGB channel triplets on :root, overridden by html.dark, so one utility
 * class re-themes everywhere with no `dark:` variants.
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./*.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ignite: {
          DEFAULT: 'rgb(var(--c-ignite) / <alpha-value>)',
          dark: 'rgb(var(--c-ignite-dark) / <alpha-value>)',
          light: 'rgb(var(--c-ignite-light) / <alpha-value>)',
          50: '#fff1f1',
          100: '#ffdada',
          200: '#ffb3b3',
          300: '#ff8080',
          400: '#ff4d4d',
          500: '#ed1515',
          600: '#b30f0f',
          700: '#8a0c0c',
          800: '#5c0808',
          900: '#330404',
        },
        base: 'rgb(var(--c-base) / <alpha-value>)',
        surface: {
          1: 'rgb(var(--c-surface-1) / <alpha-value>)',
          2: 'rgb(var(--c-surface-2) / <alpha-value>)',
          3: 'rgb(var(--c-surface-3) / <alpha-value>)',
        },
        content: {
          DEFAULT: 'rgb(var(--c-content) / <alpha-value>)',
          muted: 'rgb(var(--c-content-muted) / <alpha-value>)',
        },
        success: 'rgb(var(--c-success) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        display: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      // IgniteAI Studio's crisper corners (its cards are rounded-lg, controls rounded-md).
      borderRadius: {
        xl: '10px',
        '2xl': '12px',
        '3xl': '16px',
      },
      boxShadow: {
        // Studio's red glow (ai-rag/tailwind.config.ts).
        glow: '0 0 0 1px rgba(237,21,21,0.35), 0 0 18px -2px rgba(237,21,21,0.45)',
        'glow-sm': '0 0 12px -3px rgba(237,21,21,0.5)',
      },
      transitionTimingFunction: {
        liquid: 'cubic-bezier(0.22, 1, 0.36, 1)',
        spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        blink: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0' } },
      },
      animation: {
        'fade-up': 'fade-up 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 2.4s linear infinite',
        blink: 'blink 1s step-end infinite',
      },
    },
  },
  plugins: [],
};
