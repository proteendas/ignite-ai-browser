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
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"Segoe UI Variable"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        display: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Display"', '"Segoe UI Variable Display"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"SF Mono"', '"JetBrains Mono"', 'ui-monospace', 'Menlo', 'monospace'],
      },
      transitionTimingFunction: {
        liquid: 'cubic-bezier(0.22, 1, 0.36, 1)',
        spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
      keyframes: {
        'ember-drift': {
          '0%, 100%': { transform: 'translate3d(0,0,0) scale(1)' },
          '33%': { transform: 'translate3d(7%, -5%, 0) scale(1.1)' },
          '66%': { transform: 'translate3d(-6%, 6%, 0) scale(0.94)' },
        },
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
        'ember-drift': 'ember-drift 28s ease-in-out infinite',
        'ember-drift-slow': 'ember-drift 41s ease-in-out infinite reverse',
        'fade-up': 'fade-up 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 2.4s linear infinite',
        blink: 'blink 1s step-end infinite',
      },
    },
  },
  plugins: [],
};
