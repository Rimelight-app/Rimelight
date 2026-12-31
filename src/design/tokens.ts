/**
 * Every colour, size and movement of Rimelight, for both themes (0.8.0).
 *
 * This is the one place for them. The stylesheets use them as custom
 * properties (`var(--panel-shadow)`), Tailwind's classes get theirs from here
 * (tailwind.config.js), and TypeScript imports them. css.ts turns the sets
 * below into the custom properties; docs/design.md says what goes where.
 *
 * tools/dev-rig/design-unit.mjs fails when a colour, a curve or a time is
 * written anywhere else.
 *
 * Plain data, and only TypeScript that can be left out: the checks run it with
 * Node as it is.
 */

// ---------------------------------------------------------------- colours

export const white = (strength: number) => `rgb(255 255 255 / ${strength})`
export const black = (strength: number) => `rgb(0 0 0 / ${strength})`
/** The neutral dark of the frosted pop-ups. */
const night = (strength: number) => `rgb(18 18 24 / ${strength})`
/** The darker one under clear glass. */
const deep = (strength: number) => `rgb(10 10 14 / ${strength})`
/** Dialogs, Settings, the update window. */
const window_ = (strength: number) => `hsl(240 12% 9% / ${strength})`

/**
 * Tailwind's named colours (`bg-white/90`, `text-ink`, `text-rose-300`). White
 * and black come in strengths; the others say one thing each.
 */
export const palette = {
  white: '#fff',
  black: '#000',
  /** Text and icons on a white button. */
  ink: '#121216',
  /** Behind everything while there is no picture. */
  page: 'hsl(240 14% 5%)',
  /** A border whose colour nobody says; `*` in index.css says it for all but
      the parts before and after an element. */
  line: '#e5e7eb',
  /** Likes and errors. */
  red: { 300: '#fca5a5', 500: '#ef4444' },
  rose: { 300: '#fda4af', 400: '#fb7185', 500: '#f43f5e' },
  /** Good: connected, bit-perfect. */
  emerald: { 400: '#34d399', 500: '#10b981' },
  /** Look here: converted, slow. */
  amber: { 100: '#fef3c7', 300: '#fcd34d', 400: '#fbbf24' },
  orange: { 400: '#fb923c' },
  slate: { 200: '#e2e8f0', 800: '#1e293b' },
} as const

/** The window's own title bar buttons (Windows): nothing behind them. */
export const titleBar = { color: '#ff000000', symbolColor: '#ffffff' }

/** Now playing's visualizer: a bar from its top to its foot, and its peak. */
export const visualizer = {
  top: white(0.92),
  foot: white(0.28),
  peak: white(0.5),
}

/** Performance info's overlay. */
export const overlay = {
  text: palette.white,
  fill: black(0.78),
  button: white(0.14),
}

// ---------------------------------------------------------------- movement

/** Curves, as the four numbers of a CSS cubic-bezier. */
export const curves = {
  /** Fast away, soft landing: the panel, the sheet, markers, lyrics. */
  settle: [0.22, 1, 0.36, 1],
  /** Something that arrives: menus, tabs, covers. */
  enter: [0.2, 0.8, 0.2, 1],
  /** Something that goes. */
  exit: [0.4, 0, 1, 1],
  /** Under the finger: buttons, Play and Pause, rows that make room. */
  press: [0.2, 0, 0, 1],
  /** Fades of pages and backgrounds. */
  out: [0, 0, 0.2, 1],
  /** One look into another. */
  both: [0.4, 0, 0.2, 1],
} as const

export const curve = (name: keyof typeof curves) =>
  `cubic-bezier(${curves[name].join(', ')})`

/**
 * How Home's big carousel comes to its next picture. These are the numbers of
 * its library (Embla), which moves it for the arrows: in every step it gets a
 * part of the way that is left as speed, and keeps this much of its speed.
 */
export const carouselTurn = { part: 25, friction: 0.68, stepMs: 1000 / 60 }

/** How long things take, in milliseconds. */
export const times = {
  // The right-hand panel, and the page beside it
  panelOpen: 260,
  panelClose: 200,
  // The fullscreen player: its sheet and the cover that travels with it
  sheet: 300,
  sheetFadeIn: 200,
  sheetFadeOut: 250,
  /** The dark on the bar's cover goes as the picture lifts. */
  coverShade: 120,
  // A new song
  backdrop: 500,
  // Lyrics
  lyricsFollow: 320,
  lyricsWheel: 140,
  /** A word that is sung (lyrics with word times). */
  lyricsWord: 140,
  // The next one comes sooner than this: until then, within these two.
  lyricsWordQuick: 160,
  lyricsWordQuickLeast: 60,
  lyricsWordQuickMost: 85,
  // Markers that show where you are
  marker: 170,
  markerRail: 210,
  markerRailFar: 120,
  // Pages, tabs, Settings
  page: 160,
  tab: 150,
  settings: 140,
  themeFade: 240,
  placeholder: 200,
  placeholderWait: 150,
  // Menus, pop-overs, tooltips
  menuIn: 160,
  menuOut: 105,
  tipIn: 100,
  tipOut: 75,
  /** The pills above the player bar. */
  pill: 200,
  // Covers
  coverIn: 220,
  coverFade: 300,
  /** A part of a page that folds. */
  section: 300,
  // Buttons
  press: 90,
  release: 150,
  playPause: 180,
  /** A heart or star that fills. */
  pop: 240,
  // Lists
  rowGlide: 150,
  pinnedTitles: 120,
  scrollbarStays: 600,
  // Going on for as long as something does
  playingBars: 600,
  playingBarsStep: 70,
  searching: 1600,
  searchingWait: 250,
  marqueeWait: 2000,
} as const

/** Tailwind's `duration-…` classes. */
export const steps = [150, 200, 300, 500, 700] as const

// ---------------------------------------------------------------- sizes

/** The window's fixed parts. What only one component has stays with it. */
const sizes = {
  'header-height': '44px',
  'player-height': '100px',
  'rail-width': '56px',
  'side-panel-width': '360px',
  'content-inset-left': 'calc(var(--rail-width) + 24px)',
  'content-height': 'calc(100vh - var(--header-height) - var(--player-height))',
  'shadow-header-height': '80px',
  'shadow-header-distance': 'calc(var(--shadow-header-height) + 1.5rem)',
  'empty-content-height':
    'calc(100vh - var(--header-height) - var(--shadow-header-height) - var(--player-height))',
}

// ---------------------------------------------------------------- shadows

/** Tailwind's `shadow-…` classes, next to its own `shadow-sm` to `shadow-lg`. */
export const shadows = {
  /** Small covers in the command menu's lists. */
  'cover-list': `0 0 5px ${white(0.05)}`,
  // Under covers and round buttons (0.8.1). They were always meant to be
  // there, but were written in a way that draws nothing.
  /** Cards: Home, Albums, Search, Statistics. */
  'cover-card': `0 16px 36px -18px ${black(0.7)}`,
  /** The large one on an album's page and on Now playing. */
  'cover-page': `0 28px 60px -24px ${black(0.75)}`,
  /** The large picture at the top of Home. */
  'cover-home': `0 20px 40px -20px ${black(0.7)}`,
  'cover-fullscreen': `0 40px 80px -30px ${black(0.8)}`,
  'cover-bar': `0 8px 20px -8px ${black(0.6)}`,
  /** Play on a card, on a page and in the fullscreen player. */
  'play-card': `0 10px 24px -8px ${black(0.6)}`,
  'play-page': `0 10px 28px -12px ${white(0.45)}`,
  'play-fullscreen': `0 14px 36px -12px ${black(0.6)}`,
  'play-fullscreen-over': `0 14px 40px -10px ${black(0.75)}`,
  /** A song of the queue in the hand. */
  'row-lifted': `0 12px 32px -12px ${black(0.8)}`,
}

/** Tailwind's `drop-shadow-…`: the logo in the title bar. */
export const dropShadows = {
  logo: `0 2px 6px ${black(0.35)}`,
  'logo-liquid': `0 2px 8px ${black(0.45)}`,
}

/** Tailwind's `text-shadow-…`. */
export const textShadows = {
  lg: `0px 1px 2px ${black(0.1)}, 0px 3px 2px ${black(0.1)}, 0px 4px 8px ${black(0.1)}`,
}

/** The hairline around a cover (Tailwind's `ring-1 ring-white/10`). */
export const coverEdge = `0 0 0 1px ${white(0.1)}`

// ---------------------------------------------------------------- both themes

/** The background without a picture. */
const plain = `radial-gradient(120% 80% at 20% 0%, rgb(70 70 90 / 0.35), transparent 60%), radial-gradient(90% 70% at 100% 100%, rgb(40 40 60 / 0.4), transparent 60%), ${palette.page}`
export const plainBackdrop = plain

/** The dark over the blurred cover, from the window's top to its bottom. */
const wash = (top: number, middle: number, bottom: number) =>
  `linear-gradient(to bottom, ${black(top)}, ${black(middle)}, ${black(bottom)})`
const washes = {
  darkest: wash(0.55, 0.65, 0.8),
  dark: wash(0.35, 0.45, 0.65),
  light: wash(0.15, 0.25, 0.5),
}
/** The same background setting is a step darker in Liquid Glass. */
export const washOf = {
  glass: { dim: washes.darkest, normal: washes.dark, vivid: washes.light },
  liquid: { normal: washes.darkest, vivid: washes.dark },
}

const shared: Record<string, string> = {
  ...sizes,
  page: palette.page,
  ink: palette.ink,

  // Frosted pop-ups (0.6.9): top pop-ups, tooltips, pop-overs, hover cards.
  // White text keeps 4.5:1 on the fill even over a white cover.
  'frost-fill': night(0.6),
  'frost-fill-solid': night(0.94),
  'frost-stroke': white(0.1),
  'frost-text': white(0.95),
  'frost-shadow': `0 10px 30px -10px ${black(0.6)}, inset 0 1px 0 ${white(0.06)}`,
  'frost-error-fill': 'rgb(110 26 34 / 0.72)',
  'frost-error-fill-solid': 'rgb(96 16 24 / 0.95)',
  'frost-error-stroke': 'rgb(255 130 130 / 0.3)',
  'frost-error-mark': 'rgb(255 175 175)',
  // The clearer one: tooltips, pop-overs, hover cards. The blur darkens what
  // is behind it and the text has a soft shadow instead of a deep fill.
  'frost-clear-fill': night(0.24),
  'frost-clear-dim': '0.78',
  'frost-clear-halo': `0 1px 3px ${black(0.45)}`,

  // Cards, chips and bars on the page (.glass-panel, .glass-chip, .glass-blur)
  'panel-shadow': `0 10px 40px -12px ${black(0.45)}, inset 0 1px 0 ${white(0.05)}`,
  'bar-fill': 'rgb(20 20 28 / 0.35)',
  'panel-fill-solid': night(0.78),
  'chip-fill-solid': white(0.1),

  // Settings and the update window
  'window-fill': window_(0.62),
  'window-fill-solid': window_(0.92),
  'window-shadow': `0 30px 80px -20px ${black(0.6)}, inset 0 1px 0 ${white(0.06)}`,
  'window-dim': black(0.4),
  /** The update window over Settings, which has darkened the page already. */
  'window-dim-more': black(0.18),
  'dialog-fill': window_(0.88),

  // Right-click and "…" menus in Glass
  'menu-fill': black(0.35),
  'menu-fill-solid': 'rgb(20 20 20 / 0.94)',
  'menu-stroke': white(0.12),
  'menu-shadow': `0 20px 50px -12px ${black(0.55)}, inset 0 1px 0 ${white(0.08)}`,

  // Small things
  'scrollbar-thumb': white(0.14),
  'scrollbar-thumb-over': white(0.24),
  'selection-fill': white(0.22),
  'control-thumb': 'rgb(255 255 255)',
  'switch-thumb-on': 'rgb(18 18 22)',
  'switch-track-off': white(0.14),
  'slider-accent': 'rgb(244 244 245)',
  /** Words of the current line that are still to come. */
  'lyrics-word': white(0.45),
  'progress-ring': `0 0 0 3px ${white(0.45)}`,
  /** A player button under the pointer and pressed. */
  'press-fill': white(0.16),
  'face-fill': 'rgb(255 255 255)',
  'face-over': '0.09',
  'face-press': '0.16',
  // The mini player (mini/mini.css): its two window buttons, on the
  // background and over the cover
  'mini-fill': black(0.42),
  'mini-fill-over': black(0.62),
  'mini-over-cover': black(0.62),
  /** Under the title, where the cover is the whole window. */
  'mini-shade': `linear-gradient(to top, ${black(0.8)}, transparent)`,
  'mini-capsule': black(0.42),
  'card-shade': `linear-gradient(to top, ${black(0.45)}, transparent)`,
}

/**
 * Glass: the cover, blurred, behind the whole window. Every colour can carry
 * its own strength (`-a`), so surfaces and text stay translucent over it.
 * Liquid Glass starts from these.
 */
const glass = {
  radius: '1rem',

  background: '240 14% 5%',
  'background-a': '0',
  'background-foreground': '240 12% 8%',
  'background-foreground-a': '0',

  foreground: '0 0% 100%',
  card: '0 0% 100%',
  'card-a': '0.05',
  'card-foreground': '0 0% 100%',
  popover: '240 12% 9%',
  'popover-a': '0.86',
  'popover-foreground': '0 0% 100%',

  primary: '0 0% 96%',
  'primary-foreground': '240 12% 8%',
  secondary: '0 0% 100%',
  'secondary-a': '0.1',
  'secondary-foreground': '0 0% 100%',
  muted: '0 0% 100%',
  'muted-a': '0.06',
  'muted-foreground': '0 0% 100%',
  'muted-foreground-a': '0.58',
  accent: '0 0% 100%',
  'accent-a': '0.09',
  'accent-foreground': '0 0% 100%',
  destructive: '0 72% 51%',
  'destructive-foreground': '0 0% 100%',

  border: '0 0% 100%',
  'border-a': '0.08',
  input: '0 0% 100%',
  'input-a': '0.12',
  ring: '0 0% 100%',
  'ring-a': '0.35',

  'glass-fill': white(0.055),
  'glass-fill-strong': white(0.09),
  'glass-stroke': white(0.09),
  'glass-blur': '28px',
}

/** The same names inside a frosted pop-up: stronger, it lies over anything. */
const inFrost = {
  foreground: '0 0% 100%',
  'foreground-a': '1',
  'popover-foreground': '0 0% 100%',
  'popover-foreground-a': '1',
  card: '0 0% 100%',
  'card-a': '0.05',
  'card-foreground': '0 0% 100%',
  'card-foreground-a': '1',
  secondary: '0 0% 100%',
  'secondary-a': '0.1',
  'secondary-foreground': '0 0% 100%',
  'secondary-foreground-a': '1',
  muted: '0 0% 100%',
  'muted-a': '0.06',
  'muted-foreground': '0 0% 100%',
  'muted-foreground-a': '0.78',
  accent: '0 0% 100%',
  'accent-a': '0.1',
  'accent-foreground': '0 0% 100%',
  'accent-foreground-a': '1',
  border: '0 0% 100%',
  'border-a': '0.1',
  input: '0 0% 100%',
  'input-a': '0.14',
}

/** The edges of the window in Liquid Glass, where the floating pieces are. */
const edge = (strength: number) => `rgb(8 7 12 / ${strength})`

/**
 * Liquid Glass: sharp content on a dark window with a little of the cover's
 * colour, and clear pieces floating above it. `--lg-cover`, the song's colour,
 * is set while the app runs (liquid/backdrop.tsx).
 */
const liquid = {
  'lg-canvas': 'hsl(250 14% 5.5%)',
  // How much of the song's colour: over the window, at its top, top left
  'lg-tint': '11%',
  'lg-glow': '34%',
  'lg-glow-side': '16%',

  // The dark in a piece of glass, by its thickness
  'lg-dim-thin': 'rgb(14 14 20 / 0.32)',
  'lg-dim-bar': 'rgb(14 14 20 / 0.36)',
  'lg-dim-thick': 'rgb(14 14 20 / 0.42)',
  // … and in clear glass
  'lg-dim-clear': black(0.2),
  'lg-dim-player': deep(0.3),
  'lg-dim-menu': deep(0.34),
  // Frosted instead of bending (Reduce effects): deeper, it has more blur
  'lg-frost-blur': '22px',
  'lg-frost-dim': 'rgb(16 16 22 / 0.56)',
  'lg-frost-dim-thick': 'rgb(16 16 22 / 0.66)',
  'lg-frost-dim-clear': black(0.32),

  'lg-text': white(0.95),
  /** The dark around text and icons on clear glass: 4.5:1 on bright covers. */
  'lg-halo': `0 0 7px ${black(0.6)}, 0 1px 2px ${black(0.55)}`,
  'lg-halo-icon': `drop-shadow(0 0 3px ${black(0.55)})`,

  // The light in a piece, and the shadow under it
  'lg-inner': `inset 0 0 18px -6px ${white(0.12)}`,
  'lg-inner-thin': `inset 0 0 10px -4px ${white(0.12)}`,
  'lg-inner-thick': `inset 0 0 26px -8px ${white(0.14)}`,
  'lg-inner-pill': `inset 0 0 14px -6px ${white(0.12)}`,
  'lg-shadow': `0 10px 30px -10px ${black(0.5)}, 0 2px 8px -2px ${black(0.25)}`,
  'lg-shadow-thin': `0 6px 16px -8px ${black(0.45)}`,
  'lg-shadow-thick': `0 24px 60px -18px ${black(0.65)}, 0 4px 14px -4px ${black(0.3)}`,
  'lg-shadow-tip': `0 6px 16px -8px ${black(0.5)}`,
  /** The rim: a thin bright edge, brightest top left and bottom right. */
  'lg-rim-light': `linear-gradient(135deg, ${white(0.55)} 0%, ${white(0.12)} 22%, ${white(0.04)} 48%, ${white(0.1)} 76%, ${white(0.38)} 100%)`,

  // Fills on glass and on the page: rows, buttons, cards
  'lg-fill-hover': white(0.08),
  'lg-fill-active': white(0.16),
  'lg-chip': white(0.08),
  'lg-chip-over': white(0.15),
  'lg-field': white(0.06),
  'lg-line': white(0.12),
  'lg-line-titles': white(0.07),
  'lg-card': white(0.045),
  'lg-card-stroke': white(0.06),
  /** Play and Pause until the cover's colour is known. */
  'lg-play': 'rgb(244 244 245 / 0.92)',
  'lg-play-glow': white(0.45),

  // Scroll edges
  'lg-top-fade': `linear-gradient(to bottom, ${edge(0.86)}, ${edge(0.62)} 45%, ${edge(0.2)} 78%, ${edge(0)})`,
  'lg-top-fade-height': '76px',
  'lg-bottom-fade': `linear-gradient(to top, ${edge(0.84)}, ${edge(0.56)} 50%, ${edge(0)})`,
  'lg-bottom-fade-height': '136px',
  /** Where pinned things stick: just under the top pieces. */
  'lg-sticky-top': 'calc(var(--header-height) + 6px)',

  /** Two more colours behind the sign-in card, for its glass to bend. */
  'lg-login-blue': 'rgb(70 120 230 / 0.42)',
  'lg-login-pink': 'rgb(230 110 180 / 0.32)',
}

/** What the picture of the window behind pinned titles is made of. */
const liquidBackground = {
  normal: { 'lg-wash': washOf.liquid.normal },
  vivid: { 'lg-wash': washOf.liquid.vivid },
}

/** Selector → its custom properties. css.ts writes them out. */
export const sets: Record<string, Record<string, string>> = {
  ':root': { ...shared, 'plain-backdrop': plain },
  '.glass': glass,
  'html body .cp-frost.cp-frost': inFrost,
  ':root.liquid-glass': liquid,
  ':root.liquid-glass[data-lg-bg="normal"]': liquidBackground.normal,
  ':root.liquid-glass[data-lg-bg="vivid"]': liquidBackground.vivid,
}

// ---------------------------------------------------------------- the lens

/** How thick a piece of Liquid Glass is; `clear` keeps what is under sharp. */
interface LensSpec {
  /** Width of the bending zone along the rim (px). */
  bezel: number
  /** How far content at the very rim is pulled from (px). */
  strength: number
  /** Blur before bending (px, standard deviation). */
  blur: number
  /** Rainbow split: red bends this much more, blue this much less. */
  split: number
  saturate: number
  /** Dims what is behind (1 = not at all). Clear glass keeps the page sharp,
   * so it darkens it instead, for 4.5:1 text over bright covers. */
  dim?: number
}

// Starting values from Hristo's prototype (bend zone 14–26 px, strength
// 26–62 px, split ±10–12 %, blur 1–2 px on bars, ~8 px on panels), tuned by
// eye: a little more blur on pieces that carry text, so what passes under
// them doesn't compete with their labels.
export const lenses: Record<
  'tip' | 'thin' | 'bar' | 'thick',
  Record<'regular' | 'clear', LensSpec>
> = {
  // Tooltips: a small capsule of clear glass, the player bar's material at a
  // tooltip's size, dimmed like the bar for 4.5:1 text.
  tip: {
    regular: { bezel: 12, strength: 24, blur: 2, split: 0.1, saturate: 1.5 },
    clear: {
      bezel: 12,
      strength: 24,
      blur: 0,
      split: 0.1,
      saturate: 1.25,
      dim: 0.62,
    },
  },
  thin: {
    regular: { bezel: 14, strength: 28, blur: 2.4, split: 0.1, saturate: 1.5 },
    clear: { bezel: 14, strength: 26, blur: 0, split: 0.1, saturate: 1.2 },
  },
  bar: {
    regular: { bezel: 18, strength: 44, blur: 3.5, split: 0.11, saturate: 1.6 },
    clear: {
      bezel: 18,
      strength: 36,
      blur: 0,
      split: 0.11,
      saturate: 1.25,
      dim: 0.62,
    },
  },
  thick: {
    regular: { bezel: 26, strength: 62, blur: 8, split: 0.12, saturate: 1.7 },
    clear: {
      bezel: 24,
      strength: 52,
      blur: 0.6,
      split: 0.12,
      saturate: 1.3,
      dim: 0.58,
    },
  },
}
