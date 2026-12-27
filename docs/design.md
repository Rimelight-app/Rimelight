# Colours, sizes and movement (0.8.0)

For developers. Every colour, shadow, curve and time of both themes, and the
sizes that belong to the whole window, stand in one file:
**`src/design/tokens.ts`**. Until 0.7.5 they were in five places, some of them
two or three times.

| Where a value is needed | How it gets there |
|---|---|
| Stylesheets | custom properties: `var(--panel-shadow)`, `var(--time-pop)`, `var(--ease-settle)`. `src/design/css.ts` makes them, `tailwind.config.js` puts them at the top of the sheet |
| Components | Tailwind's classes: `text-ink`, `bg-white/90`, `duration-200`. Tailwind has only the colours and times of the file, so a class with another one doesn't exist |
| TypeScript | `import { curve, times } from '@/design/tokens'` |

## The sets

| Set | For |
|---|---|
| `shared` | both themes: the window's sizes, frosted pop-ups, cards, Settings, scrollbars, switches, the press of a button |
| `glass` | Glass, and what Liquid Glass starts from (its root has both classes) |
| `inFrost` | the same names inside a frosted pop-up |
| `liquid` | Liquid Glass: its window, the dark, light and shadow of a piece, scroll edges |
| `lenses` | how a piece of Liquid Glass bends, by its thickness |

A name says what something is for, not what it looks like (`--menu-fill`, not
`--black-35`). White and black in a strength (`bg-white/90`) are the exception:
they are what most of the interface is drawn with, and the strength is the
value.

## What stays elsewhere

- A size that only one component has stays with it: a cover's side, a gap.
- Two pictures keep their colours: the logo, and the two small drawings in
  Settings → Appearance (`src/theme-tiles.css`).
- Colours taken from a cover (`utils/coverImage.ts`) are worked out while the
  app runs. They reach the page through `utils/live-style.ts`, never through
  the root (docs/performance.md, "Styling the whole page").
- Times that aren't seen (waiting for a server, saving) stay with their code.

## Changing something

1. Change the value in `tokens.ts`. If two places should differ from now on,
   give the second a name of its own.
2. `node tools/dev-rig/design-unit.mjs`: fails when a colour, a curve or a time
   is written anywhere else, a name doesn't exist, or a value is used nowhere.
3. `node tools/dev-rig/frost-unit.mjs` and `menus-unit.mjs`: text stays
   readable on the frosted surfaces.
4. Pictures of every screen in both themes, before and after
   (`theme-shots.mjs`).

A shadow can't be written as a Tailwind class with a value
(`shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]`): the plugin for layered shadows
takes it for a colour, and nothing shows. Nine places had one until 0.7.5:
covers, Play buttons, a row while it is dragged. 0.8.1 brought these shadows
back as names in `shadows` (`cover-card`, `play-page`, `row-lifted` and so on).
Text beside such a cover needs `relative`, or the shadow lies over it.
