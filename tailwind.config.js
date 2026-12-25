import tailwindAnimate from 'tailwindcss-animate'
import extendedShadows from 'tailwind-extended-shadows'
import { customProperties } from './src/design/css.ts'
import {
  curve,
  dropShadows,
  palette,
  shadows,
  steps,
  textShadows,
  times,
} from './src/design/tokens.ts'

/**
 * Tailwind's classes. Colours, shadows, curves and times come from
 * src/design/tokens.ts, the one place for them; nothing is written here.
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  darkMode: ['class'],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
    // Its names would be taken for classes.
    '!./src/design/**',
  ],
  prefix: '',
  theme: {
    // Only what tokens.ts has: a class with another colour doesn't exist.
    colors: {
      ...palette,
      transparent: 'transparent',
      current: 'currentColor',
      inherit: 'inherit',
    },
    transitionDuration: {
      DEFAULT: `${times.release}ms`,
      ...Object.fromEntries(steps.map((ms) => [ms, `${ms}ms`])),
    },
    transitionTimingFunction: {
      DEFAULT: curve('both'),
      linear: 'linear',
      in: curve('exit'),
      out: curve('out'),
      'in-out': curve('both'),
    },
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      borderColor: { DEFAULT: palette.line },
      fontFamily: {
        sans: [
          'Inter Variable',
          'Inter',
          'Noto Sans SC',
          'Noto Sans HK',
          'Noto Sans JP',
          'Noto Sans KR',
          'sans-serif',
        ],
      },
      spacing: {
        header: 'var(--header-height)',
        player: 'var(--player-height)',
        content: 'var(--content-height)',
        'empty-content': 'var(--empty-content-height)',
        'shadow-header': 'var(--shadow-header-height)',
        'shadow-header-distance': 'var(--shadow-header-distance)',
        toast: 'var(--toastify-toast-container-height)',
      },
      colors: {
        border: 'hsl(var(--border) / calc(var(--border-a, 1) * <alpha-value>))',
        input: 'hsl(var(--input) / calc(var(--input-a, 1) * <alpha-value>))',
        ring: 'hsl(var(--ring) / calc(var(--ring-a, 1) * <alpha-value>))',
        background: {
          DEFAULT: 'hsl(var(--background) / calc(var(--background-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--background-foreground) / calc(var(--background-foreground-a, 1) * <alpha-value>))',
        },
        foreground: 'hsl(var(--foreground) / calc(var(--foreground-a, 1) * <alpha-value>))',
        primary: {
          DEFAULT: 'hsl(var(--primary) / calc(var(--primary-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--primary-foreground) / calc(var(--primary-foreground-a, 1) * <alpha-value>))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary) / calc(var(--secondary-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--secondary-foreground) / calc(var(--secondary-foreground-a, 1) * <alpha-value>))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive) / calc(var(--destructive-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--destructive-foreground) / calc(var(--destructive-foreground-a, 1) * <alpha-value>))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted) / calc(var(--muted-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--muted-foreground) / calc(var(--muted-foreground-a, 1) * <alpha-value>))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent) / calc(var(--accent-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--accent-foreground) / calc(var(--accent-foreground-a, 1) * <alpha-value>))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover) / calc(var(--popover-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--popover-foreground) / calc(var(--popover-foreground-a, 1) * <alpha-value>))',
        },
        card: {
          DEFAULT: 'hsl(var(--card) / calc(var(--card-a, 1) * <alpha-value>))',
          foreground: 'hsl(var(--card-foreground) / calc(var(--card-foreground-a, 1) * <alpha-value>))',
        },
        'windows-red': 'hsl(var(--windows-red) / calc(var(--windows-red-a, 1) * <alpha-value>))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        marquee: {
          '0%': { transform: 'translate3d(0, 0, 0)' },
          '5%': { transform: 'translate3d(0, 0, 0)' },
          '50%': { transform: 'translate3d(var(--tw-translate-x-end), 0, 0)' },
          '55%': { transform: 'translate3d(var(--tw-translate-x-end), 0, 0)' },
          '100%': { transform: 'translate3d(0, 0, 0)' },
        },
        'slide-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-collapsible-content-height)' },
        },
        'slide-up': {
          from: { height: 'var(--radix-collapsible-content-height)' },
          to: { height: '0' },
        },
        'backdrop-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
      },
      animation: {
        marquee: `marquee var(--tw-marquee-time) linear ${times.marqueeWait}ms infinite`,
        'slide-down': `slide-down ${times.section}ms ease-out`,
        'slide-up': `slide-up ${times.section}ms ease-out`,
        'backdrop-in': `backdrop-in ${times.backdrop}ms ${curve('out')} both`,
      },
      gridTemplateColumns: {
        player:
          'minmax(250px, 1fr) minmax(0px, 1fr) minmax(0px, 1fr) minmax(250px, 1fr)',
        'table-fallback':
          'minmax(40px, 50px) minmax(0px, 3fr) minmax(0px, 2fr) minmax(0px, 1fr) minmax(0px, 1fr) minmax(0px, 1fr) minmax(60px, 70px) minmax(100px, 120px)',
        header:
          'minmax(180px, 1fr) minmax(0px, 1fr) minmax(0px, 1fr) minmax(180px, 1fr)',
      },
      flexBasis: {
        '1/8': '12.5%',
      },
      maskImage: {
        'marquee-fade':
          'linear-gradient(270deg, transparent 0%, rgb(0, 0, 0) 3%, rgb(0, 0, 0) 97%, transparent 100%)',
        'marquee-fade-finished':
          'linear-gradient(270deg, transparent 0%, rgb(0, 0, 0) 3%, rgb(0, 0, 0) 100%, transparent 100%)',
        'carousel-item': 'radial-gradient(circle, white 100%, transparent 0)',
        'big-player-lyrics':
          'linear-gradient(180deg, transparent 0%, rgb(0, 0, 0) 25%, rgb(0, 0, 0) 75%, transparent 100%)',
        lyrics:
          'linear-gradient(180deg, transparent 0%, rgb(0, 0, 0) 10%, rgb(0, 0, 0) 90%, transparent 100%)',
        'unsynced-lyrics':
          'linear-gradient(180deg, transparent 0%, rgb(0, 0, 0) 4%, rgb(0, 0, 0) 96%, transparent 100%)',
      },
      boxShadow: shadows,
      dropShadow: dropShadows,
      textShadow: textShadows,
    },
  },
  plugins: [
    tailwindAnimate,
    // Its CommonJS build keeps the plugin under `default`.
    extendedShadows.default ?? extendedShadows,
    function ({ addBase }) {
      addBase(customProperties())
    },
    function ({ matchUtilities, theme }) {
      matchUtilities(
        {
          maskImage: (value) => {
            return {
              maskImage: value,
            }
          },
        },
        {
          values: theme('maskImage'),
        },
      )
    },
    function ({ matchUtilities, theme }) {
      matchUtilities(
        {
          'text-shadow': (value) => {
            return {
              textShadow: value,
            }
          },
        },
        {
          values: theme('textShadow'),
        },
      )
    },
  ],
}
