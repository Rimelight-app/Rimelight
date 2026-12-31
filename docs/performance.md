# Performance – how Rimelight stays smooth (desktop, since 0.7.1)

For developers. What owns timing, what may change how often, how the Liquid
Glass caches live and die, what happens in the background, and how to
measure and investigate a regression.

## Rules of thumb

- Anything that moves is time-based: position = f(time), never "n pixels per
  frame". Clamp the time step (queue auto-scroll: 0–50 ms) so a stalled frame
  or a return from the background doesn't jump.
- No React state that changes per frame or per playback tick. Moving things
  are driven by the compositor (Web Animations, CSS transitions) or written to
  the DOM directly. React re-renders at most once a second for playback (the
  time text).
- Never limit frame rate, never disable VSync or GPU acceleration, never
  raise priority, never busy-wait. Don't poll mpv at display rate.
- Curves and times come from `src/design/tokens.ts` (docs/design.md).
- Measure before and after; keep a change only if its target improves and no
  scenario gets worse (see Measuring).

## Who owns timing

| Thing | Owner | Rate |
|---|---|---|
| Playback position for the UI | `src/service/playback-clock.ts` (+ pure `playback-clock-rules.ts`) | events from the media element: built-in ≈ 4/s, mpv ≈ 5/s (main process throttles to 200 ms) |
| Progress bars (player bar, fullscreen) | `src/app/components/ui/live-progress.tsx` | whole device pixels. Up to 8 a second (nearly every song) a timer, exactly when the next one is reached (`pixelAt`); faster, a Web Animation with one step per pixel. Since 0.8.0: a running animation wakes the compositor for every frame of the screen, also when nothing moves |
| Time text, store `playerProgress` | player store `setProgress` | once a second; equal values are not set |
| Synced lyrics | `src/app/components/fullscreen/smooth-lyrics.tsx` | one timeout to the next line's start, rechecked against the clock when it fires, on every clock change and when the page becomes visible |
| Lyrics with word times | `LineWords` there, `line-words.ts` (how they fade) | the current line only: one timeout to the next word, which sets an attribute on its `<span>` and fades its colour (60 to 140 ms, painted on the main thread); React draws once per line. **Never its opacity:** an animated opacity gives the word a layer, everything drawn behind it another one, and letters there are rounded to other pixels: the lines below hopped with every word in 0.8.2. For the same reason the 16 lines on either side of the current one have layers of their own all the time. While the window is hidden or the panel lies behind the fullscreen player the line is plain text and there is no timeout |
| Fullscreen moving background | `gradient-backdrop.tsx` | 30 fps by design; none while the song is paused (0.8.3), once a new cover has faded in |
| Queue drag edge scroll | `queue-drag.ts` (`queueAutoScrollSpeed/Step`) | px per second, independent of refresh |

The clock turns reports into segments `{at, from, rate, adjust, adjustMs}`:
small differences are taken out over 1 s (never backwards), a seek, a song
change or a big difference jumps. A media element that is `waiting`, or that
stops reporting for 1.5 s while playing (`STALL_MS`), counts as stopped.

The clock is visual only. Scrobbling, "now playing", track completion, queue
advance, handoff and repeat detection keep using the engine's own
reports through the player store – never the clock's prediction.

## High-frequency state

- Player store: `playerProgress` and `listenTime` are not persisted with the
  store any more; they are saved on their own (`player_progress` in
  localStorage + `userData/player-progress.json` written by the main
  process), every 4 s while playing and at once on pause, seek, song change
  and quit. The store still carries a resume point for older versions,
  updated only at those moments. Persist writes go through `dedupedStorage`
  (skips identical JSON).
- Lists: see "Lists" below. Components read the store on click
  (`getState()`) instead of subscribing when they only need a value then.
- Grid column width is a CSS variable `--gw` registered non-inherited
  (`@property --gw { syntax: "*"; inherits: false }`) – an inherited custom
  property restyles the whole subtree when it changes.

## Liquid Glass lens maps (`src/app/components/liquid/lens.ts`)

- Displacement maps are drawn and PNG-encoded in a Worker
  (`lens-map.worker.ts`, pure drawing in `lens-map.ts`); blob URLs are used as
  `feImage` sources. If the Worker fails, maps are drawn on the main thread.
- Cache: key = size (quantised to 4 px above 64 px) + radius + bezel; at most
  48 maps / 24 MB. Unused maps go least-recently-used first and their blob
  URLs are revoked. The Worker stops after 30 s idle.
- Requests are deduplicated; a result that is no longer wanted is ignored.
  While a piece resizes it keeps stretching its current map and asks for a new
  one 100 ms after the size settles; a new piece borrows the nearest cached
  map until its own arrives.
- A rim-only variant (bending only in strips along the edges) was tried in
  0.7.1 and dropped: slower in software rendering and on an Iris Xe laptop.
- Damage under the glass is expensive: anything that changes every frame on
  top of a bent piece makes Chromium filter the piece again. Hence the
  per-pixel progress steps.

## Background and visibility

- Animation frames stop when the window is minimized or in the tray; the
  carousels, overlay and lyrics timers need nothing extra. The progress bar's
  timer is held back then and set right on `visibilitychange`; its animations
  are anchored to the time they are made
  (`startTime`), so a song change while frames are held back is right when
  they return. Lyrics re-check on `visibilitychange`.
- Audio, buffering, gapless preparation, playback reporting, scrobbling,
  handoff, media keys and the sleep timer are never paused for this.

## Performance info and privacy

Settings → About → Performance info (`performance-info.tsx`,
`src/utils/frame-overlay.ts`, `electron/main/core/perf.ts`). The overlay is
off by default and costs nothing when off; `RIMELIGHT_FPS=1` turns it on for
a session, `RIMELIGHT_TRACE=1` records a trace from start-up. Saved traces
are cleaned in place on a worker thread (`trace-scrub.ts`: server addresses,
sign-in parameters, file URLs outside the app, home folder, user name, music
folders → `x` of the same length) and stay in Downloads. Copied reports
contain no URLs. Nothing is uploaded.

## Measuring (tools/dev-rig)

Build with function names kept (`RIMELIGHT_PERF_NAMES=1 pnpm electron:build`),
copy `out/ package.json resources build` to a folder and point
`RIMELIGHT_APP` at it. Rig: local Navidrome (`navidrome.sh`), test library
(`make_big_library.py`), Xvfb (`perf/xrun.sh`). Set
`NO_PROXY=127.0.0.1,localhost` in cloud sessions.

| Tool | What |
|---|---|
| `perf/xrun-scenarios.sh` (`perf/scenarios.mjs`) | scenarios 1–10 and 13 per theme and scale: main-thread work per frame from the trace, long animation frames, style recalcs, React commits/re-renders (also of components already on screen), localStorage writes, lens maps. `ONLY=`, `THEMES=`, `SCALES=`, `REPEAT=`, `OUT=` |
| `perf/compare.mjs a.json b.json` | the two runs side by side |
| `perf/baseline-0.7.0.json` | 0.7.0 on the same rig |
| `perf/background.mjs` | CPU per process in visible/minimized/tray, playing/paused; restore check |
| `perf/soak.mjs` | long session: heap after GC, DOM nodes, listeners, lens cache, memory per process |
| `perf/startup.mjs` | start-up times |
| `perf/targets.mjs` | the rows of the table in "Limits", 0.7.5 and one or two other builds in turn in one run (`--app --base --before --only --n --out`); `--check` applies the limits |
| `perf/memory.mjs` | memory by process after much browsing, with no test tool attached to the window |
| `perf/long-use.mjs` | does memory keep growing: many rounds of the same browsing, by process, with no test tool attached |
| `perf/laptop-test.sh` | on a real computer, in the desktop session: `prepare`, `measure` (pictures per second, traces, targets), `probe` (which part of Liquid Glass costs pictures; memory), `pack` |
| `perf/look-shots.mjs`, `perf/pixel-diff.mjs` | screenshots and pixel comparison for "same look" |
| `perf/trace-frames.mjs` | frame work from a saved trace |
| `e2e-progress-lyrics.mjs`, `e2e-panel-interrupt.mjs`, `e2e-071.mjs`, `e2e-perf-info.mjs`, `profile-compat.mjs` | behaviour checks |

Counts are repeatable; milliseconds on the rig (2 cores, no GPU) vary by up
to ±50 % – judge by counts, or repeat. Frame rate and GPU cost can only be
judged on real hardware (Performance info overlay, trace).

## Investigating a regression

1. Reproduce with the scenario that covers it (`ONLY=n`), old and new build,
   same rig; `perf/compare.mjs`.
2. Counts up? `react.onScreenTop` / `top` name the components; `storage.keys`
   the stored keys; `frames.counters` style/layout.
3. Time up with counts equal: record a trace (`perf/trace-frames.mjs top`)
   and look at the main thread self time by function.
4. Glass/LG cost: judge on real hardware with the overlay; the rig's
   software compositor exaggerates filter cost.

## Limits (0.8.0)

GitHub measures every push next to 0.7.5: both are built on the same machine
and take turns in the same run (`speed` in `build.yml`,
`perf/targets.mjs --check`, limits in `perf/limits.json`). A push that makes
the app slower than promised fails, and a release needs this job to pass.

- **What can be counted has a fixed limit** (`most`): requests to open Songs
  and Statistics (0), times the page is laid out while the panel slides (1).
- **Times, memory and CPU are a part of 0.7.5's** in the same run (`ofBase`),
  because such machines differ by up to half from one run to the next. The part
  is the target's own: 20 ms of 138 ms for a song change with 10 000 songs is
  14 %.
- **The playlist of 10 000 songs and the memory are measured with nothing
  attached to the window** (`perf/plain.mjs`). The test tool keeps a readable
  copy of every answer. For the playlist's 5 MB it blocks the window for as
  long as the app itself does, and it made 0.7.5's memory jump between 720 and
  890 MB from one run to the next.
- **An unlucky row is measured once more** from nothing, and the log says "on
  the second try". That is a finding, not noise, when it happens often.
- **Never raise a limit to make a push pass.** Lower it when something got
  faster for good.

| Row | Target | Limit |
|---|---|---|
| Song change, 10 000 songs | under 20 ms | 14 % |
| Song change, queue of 300 | under 16 ms | 47 % |
| Playlist of 10 000 opens | under 50 ms | 50 ms and 35 % (measured: 23–31 %) |
| Settings, first time / again | under 30 ms | 36 / 44 % (0.8.3 measured: 31 / 25 %, 0.8.2: 50 / 21 % in the same run) |
| Style work when fullscreen opens | under 60 ms | 22 % |
| Long scroll in Albums, Liquid Glass | about 900 ms | 53 % |
| The same in Glass; Songs, a playlist, the queue | lower | 60 %; 85 % |
| Requests for Songs / Statistics | 0 | 0 |
| Page layouts while the panel slides | 1 | 1 |
| Memory after much browsing | 70 % | 95 %: the target was missed, see below |
| CPU while playing, both themes | lower | 95 % |
| CPU on Home at rest, Glass / Liquid Glass (0.8.2) | half of 0.8.1's | 70 / 75 % (measured: 26 / 36 %) |

The memory target of 0.8.0 (about 30 % less than 0.7.5) was not reached. On a
ThinkPad it went from 506 to 465 MB while browsing. The limit only makes sure
that it doesn't get worse than 0.7.5 again.

There are no limits for pictures per second: GitHub's machines have no graphics
card. `perf/laptop-test.sh` measures them on a real computer.

CI also runs the deterministic checks (`*-unit.mjs`): playback clock (incl.
stalls and timer cleanup), queue auto-scroll speed, frame statistics, trace
cleaning.

## Scrolling (0.8.0)

A list moves in the compositor: its content is painted once and then only
moved. Chromium says in its trace how it made each frame of a scroll
(`PipelineReporter`, `frame_reporter.scroll_state`): `SCROLL_COMPOSITOR_THREAD`
is right; `SCROLL_RASTER` (with a graphics card) and `SCROLL_MAIN_THREAD`
(without one) mean that every step paints the page again. Until 0.7.5 that was
so everywhere, and a trace from a ThinkPad (Iris Xe, 60 Hz) showed 50 pictures
a second in Albums, with the main thread idle most of the time.

What a list needs for it:

- `will-change: scroll-position` (`src/index.css`, for all of them). Without it
  Chromium keeps the content on the window's layer, for sub-pixel text. These
  lists never had that: they lie under glass.
- No ancestor that has round corners *and* cuts off its content.
- Nothing inside with a background fixed to the window.
- Nothing drawn over the whole list, also not something you can click through
  (the rim of a glass piece lies under its content for that reason).
- A row that scrolls sideways is a stacking context (`isolation`): else a
  positioned element after it can be painted between its parts, and it loses
  its layer.
- No wheel listener that may stop the wheel. `patches/remove-scroll.patch`
  takes one out that Radix puts on the whole window while a dialog or a menu is
  open; the page behind can't be reached then anyway.

`e2e-scroll-layers.mjs` opens every place that scrolls, in both themes, and
looks at the trace. Close to the player bar (in its shadow) Chromium always
asks the page first where the pointer is; the script keeps away from there.

The other side: the compositor doesn't wait for the page, so a fast scroll can
reach rows that aren't there yet. `src/utils/scroll-top.ts` draws them further
ahead the faster it goes. It also reads the scroll position once per event,
before anything changes; use `scrolledTo(el)` in a scroll listener. Reading
`scrollTop` after a change makes the browser lay out the page twice per frame.

## Lists (0.8.0)

One system for tables, the queue and the album grid: `components/list/`.

- `rows.ts` (rules, no DOM; `list-rows-unit.mjs`) says which rows are drawn;
  `use-rows.ts` applies it. A list has a fixed pool of rows: a screen and a
  few more. Scrolling makes none and throws none away; the row furthest behind
  gets the next record. The pool is made for the lowest rows a page can have
  (`least`: cards beside the open panel), or the panel would make it anew.
- The key is the element's own name (`index % pool`), not the record's, so
  React moves nothing in the document. `reading-flow: source-order` with a
  `reading-order` per row keeps the keyboard's and screen readers' order.
- Rows are plain: one menu, one set of tooltips (`data-tip`) and one set of
  handlers for the whole table. What a row does is in `data-act`.
- `scrolled` draws in the scroll event (`flushSync`), so the rows are there in
  the frame that shows them. The next records are asked for while 3 000 px are
  left, not after the scroll has paused.
- The scrollbar's thumb is an animation that runs with the scroll position
  (`cp-thumb`). `animation-timeline` stands in a rule of its own: the
  minifier folds it into a shorthand that Chromium doesn't know.

`e2e-lists.mjs` checks what the rows show after every kind of scroll, the
keyboard, menus, tooltips, selection and the scrollbar.

## Home's big carousel (0.8.2)

Embla moves a carousel with a script that places it anew for every picture, for
about two seconds. Home's turned itself every ten seconds, so Home was the only
page that worked while nothing happened, also behind the fullscreen player.

- The timer's turn is one animation now (`home/carousel/turn.ts`): the timer
  makes Embla jump, and the track slides there from where it was drawn, with
  `translate`; Embla's own place is `transform`. The curve is Embla's motion
  worked out beforehand (`turnCurve`, a `linear()`), so it looks as before.
- From the last song to the first the last one waits on the left of the first
  one while the turn lasts, with a `translate` of its own.
- Arrows, keys and dragging stay Embla's. In the middle of a turn Embla gets
  the place that is drawn and the speed, and goes on from there.
- A turn that runs while the page gets another width ends at once, as before.
- `settle` can't be used to begin: with a jump it comes before
  `autoplay:select`.

`e2e-home-turn.mjs` holds the ten seconds in its hand and compares the places.

## Styling the whole page (0.8.0)

A style pass over all of the page's elements costs 20 to 60 ms on a slow
computer, and it came when something was about to move: three times when the
fullscreen player opened, once or twice for each menu and dialog, at every new
song and page. The causes, and what is there instead:

- **An inherited value changed on `<html>` or `<body>`.** The song's colours
  are set on the few elements that use them (`utils/live-style.ts`). While a
  dialog or menu is open a pane over the page takes the clicks
  (`.cp-page-off`, `patches/dismissable-layer.patch`), not
  `pointer-events: none` on the body.
- **A selector that can match anything**: `:first-child`, `*` or a bare `div`
  at its end, after an attribute that changes (`[data-state=open] >
  :first-child`). Give the element a class.
- **An element that comes and goes among siblings** with `:last-child` rules
  on the page: the scrollbar stays in the document and is only hidden.

The page behind the fullscreen player is not drawn: it has no opacity, which
nothing on it inherits. `e2e-work.mjs` counts the passes; it needs no fast
computer.

**Not `content-visibility: hidden`** (it was, in the test builds F to G). When
the page changes behind the player, its size containers (`container-type`: the
grid, the pinned titles) wait for a layout that never comes. If anything on the
page is then focused, the Chromium in Electron 45.8.2 ends the window's process
(a check at the end of `Document::UpdateStyleAndLayoutTree`; by its place it is
the one for containers whose styles were put off). `e2e-behind-fullscreen.mjs` changes pages
behind the player; `e2e-random-walk.mjs` found it.

## Covers (0.8.0)

- Five sizes, in `utils/cover-size.ts`; the type allows no other.
- `components/cover.tsx` is the one way to show one that fades in. In a list
  that rushes past (over 8 px/ms) none is asked for until it slows down; cards
  of a carousel load when they come into view; the last 240 stay loaded.
- With a graphics card Chromium frees unpacked covers after about half a
  minute; without one it keeps up to 1 000. What is measured without one is
  the worse case.

`e2e-covers.mjs` counts what is asked for.

## Measuring memory (0.8.0)

`perf/memory.mjs` and the memory rows of `perf/targets.mjs` measure with
nothing attached to the window (`perf/plain.mjs`). Playwright keeps a copy of
every answer of the server in there: about 70 MB after the library's first
read that the app doesn't use. The library's thread costs the main process 20
to 25 MB; more than half of that is what any thread costs in Electron.

`perf/plain.mjs` asks its first question 1.5 s after the start. Asked while
Electron starts, its inspector can end the program (0.7.5, too).

## The first picture (0.8.0)

`electron/main/core/show-window.ts`. A window is shown with its first picture.
On Wayland without a graphics chip Chromium often never draws one for a window
that isn't shown yet, so the loaded page shows it, too, 0.7 s later. A tiling
desktop also ignores `setSize`, but the page is laid out for the size asked
for and gets cut off: the test scripts leave the size alone there (`TILED` in
`perf/lib.mjs`), and the app never sets it by itself.

## The page beside the right-hand panel (0.8.0)

`components/glass/page-glide.ts`. The page takes its new width in one step
(`data-panel` on its inset) and everything visible glides there from where it
was drawn, with `translate` and `scale` only, in the panel's time and curve.

- The places are read before and after; nobody has to say how something moves.
  `data-stretch` is scaled as a whole (covers, bars); a `.cp-frame` is a card
  whose background is its `::before`, which is stretched by itself.
- The places before are those that are *drawn*, so a slide that is turned
  round starts from there. CSS shortens the way back of the panel; the glide
  gets the same part of its time.
- `followPage` is for what has a place of its own to keep: the grid holds its
  first row and draws the rows for the new size before anything is shown, a
  carousel keeps its slide.
- What gets narrower is not cut off before it has left (`data-gliding`, in
  index.css).
- Nothing may measure itself while it glides: `getBoundingClientRect` gives
  the drawn place. Lists wait for `rest`.
- **While it slides the window has nothing to do.** One animation that the
  compositor can't run alone wakes the main thread for every picture, and then
  all the others (about 60 on Albums) are worked out again, too: 2 ms each
  time. That is a colour or background that fades, a transform on an `<svg>`,
  or `translate` on inline text. So the button that opens the panel is pressed
  on a `<span>` (`.cp-press`) and lights up with a layer whose opacity changes
  (`.cp-face`). `e2e-panel-idle.mjs` lists what runs.
- An inherited value changed on the panel (`pointer-events`, `inert`, a custom
  property) styles its 450 elements again. Not in the frame the slide begins.
- A box that only holds others hands its move on to them (`passesOn`), if that
  needs no more animations: a card has two, not three.
- Liquid Glass: each lens sends its bending map to the graphics side again for
  every picture. Tried and not used: the blur as a filter of its own (no gain,
  up to 22 of 255 different) and maps of half the size (up to 40 of 255).

`e2e-panel-glide.mjs` compares every element with the panel's own progress in
every frame. `perf/panel-trace.mjs` and `thinkpad-panel-bench.sh` measure.

## Reduced motion

`transition-duration` is 0 s then, not a very short time. The default of
`transition-property` is `all`, so 0.01 ms made every change of every element
a transition, drawn one frame late (until 0.7.5).

## Desktop 0.7.2 — motion and frame measurement

- The overlay scores the most recent 2,048 intervals against the active
  display's reported refresh rate when available. It checks the display every
  three seconds while visible. A change of display index, scale or rate resets
  the session. The measured cadence is reported separately and is the fallback
  when refresh information is unavailable. The callback count spans the session.
  Use compositor traces for actual presentation and variable-refresh diagnosis.
- The panel has one close path for content and lens lifetime. The active CSS
  transform owns completion, with a timeout if the browser loses the event.
  The two selection markers use CSS transitions, so a change of destination
  starts at the displayed position. Test switches, interruption, reduced motion
  and cover handoff with tools/dev-rig/e2e-motion.mjs and e2e-panel-interrupt.mjs.
- Lyric activation still follows the playback clock. Only the time it takes to
  reach the next position changes. A regular line travels for 65% of its gap
  adjusted for playback speed, at most 680 ms. Seeks across lines snap.
- For comparable scrolling on the same display use ONLY=scroll SCROLLS=albums
  with tools/dev-rig/perf/liquid-perf.mjs. Compare THEME=glass, then
  THEME=liquid-glass, then the latter with EXP=nolens. JEXP=onepass and
  JEXP=nosat are diagnostic options only. Record the hardware and scale.

## Album and side panel scrolling in 0.7.3

The rail and the settled side panel sit in reserved gutters. They use the
same SVG filters on a viewport-aligned copy of the window background.
While the cover fades or the panel slides, keep sampling the live backdrop.
The header and player always sample the page because rows move behind them.

With the generated big library, run tools/dev-rig/e2e-album-panel.mjs for
wheel input, independent queue scrolling, short albums and cover changes.
For timing, run tools/dev-rig/perf/album-panel.mjs with RIMELIGHT_APP set
to each build in turn. Set TARGET_HZ to the verified display rate (default
60). The script measures animation callbacks during a 2.5 second round
trip at 1440 CSS pixels per second. Inspect presentation separately.

## Desktop 0.7.4 — panel, grid and queue

The page beside the panel moves in another way since 0.8.0 (above); what is
said here about the page's width in every frame is history.

- **Reversal during a close.** Opening the right-hand panel waits two frames so its content (and in Liquid Glass its lens) is ready before the slide. A reopen while the panel is still sliding out has that content already, so it now reverses in the frame of the click. A reopen with the other tab keeps the preparation frames. Measured with `e2e-panel-close-reversals.mjs` as frames whose rAF callbacks run before `data-shown` returns.
- **Grid width during the slide.** The grid's `--gw` is `calc((100cqw - fixed) / columns)` on a size container around the grid, so the browser resolves the card width inside its own layout of each frame: cards and page padding change in the same frame with no script. In 0.7.3 a ResizeObserver scheduled the write for the next rAF (one frame behind); an intermediate 0.7.4 build wrote it from the observer callback, which kept the frame in sync but laid the page out twice per frame. Measuring sync needs a read inside the same ResizeObserver broadcast; a read from rAF or a later task can sample the CSS transition at another time and shows a lag in both builds. The React catch-up for the virtualizers runs 150 ms after the width stops changing, in an idle callback (timeout 400 ms).
- **Where the slide's cost is (0.7.4 trace work).** `perf/panel-trace.mjs` attributes each open/close from a Chromium trace: main-thread style/layout/paint/script, raster tasks, Viz drawing, React commits, and Chromium's own frame reporter (presented, partial, dropped frames and presentation intervals). Probes: `PROBE=fixedinset` keeps the page inset fixed while the panel slides; on the rig it removes about 90 % of raster in Glass and half in Liquid Glass, so the per-frame re-layout and repaint of the whole page is the main shared cost of the slide. On the rig (software compositing) the dropped-frame count is set by drawing the window on the CPU and does not show whether that matters on a GPU; `perf/thinkpad-panel-bench.sh` runs the same measurements on a real machine.
- **Queue drag.** Release commits; pointercancel, Escape, blur, unmount and an external queue change cancel. Moves are applied once per frame; edge auto-scroll stops when nothing scrolls. The playing song's index follows its position (`movedIndex`), not the first matching id.
- **What the rig cannot show.** Everything above was checked on Xvfb with software compositing on 2 CPU cores. Frame delivery, GPU time, Iris Xe behaviour, 200 Hz presentation and battery power need the native runs described in the 0.7.4 build notes.

## Desktop 0.7.5 — panel states, the travelling cover, places kept

- **One machine for the panel.** `glass/panel-motion-rules.ts` holds the states closed, preparing, opening, open and closing with no React and no DOM. Every change of direction gets a new `generation`; a frame callback, a finished promise or a timer of an earlier one changes nothing. The end of the slide is asked of the browser (`whenSlideEnds`), again each time an animation reports an end: under load Chromium sends a `transitionend` at 0 ms and starts the transition again, and 0.7.4's fixed timer (slide + 50 ms) could hand Liquid Glass over to its still sample while the panel was moving.
- **When the slide starts.** Until 0.7.4 opening always waited two frames. It now starts with the first frame that has the panel's rows or lines and, in Liquid Glass, its lens in the page, and falls back to two frames. On the rig (24 opens per build, Albums, Queue) the first picture of the motion came after 107 instead of 125 ms in Glass and 140 instead of 375 ms in Liquid Glass; frame pacing during the slide didn't change beyond run-to-run noise. A film of the first use in a new process shows the rows and the bent background in the first visible picture.
- **The queue's toolbar rendered with every step of the slide** (52 tooltip components per open and close). It is memoised; 4 are left.
- **The card under your eyes stays.** Cards are square, so a narrower page moves every later row up. `grid-anchor.ts` picks the first row below the header and pushes the grid down by one CSS expression of the card's width (`top: calc(row × (start − var(--gw)))`); the browser works it out in the layout it does anyway, no script per frame. The push becomes scroll position in the same commit in which the virtualizer catches up. The browser's own scroll anchoring is off for the grid: both together moved the page twice. The user's own scrolling is kept. Read positions after a frame, not in `requestAnimationFrame`: there the cards already have the new width while the observers still have to run.
- **The cover.** `fullscreen/sheet-motion.ts` is the only thing that moves the sheet (vaul's CSS slide is off) and starts `cover-flight.ts` in the same task with the same duration and curve (300 ms, `cubic-bezier(0.22, 1, 0.36, 1)`), so the compositor runs both. The picture is laid out once at its fullscreen size and scaled; the corner radius has 25 keyframes because the visible radius isn't linear in the scale. A cover that can't travel stays, and `coverFlight` in the test hook says why. Liquid Glass used to wait up to 250 ms for artwork and two frames for its lenses to go; it now sets off in the frame that has the change. On the rig its first picture comes after 158 instead of 186 to 218 ms when opening and after 229 to 247 (0.7.4: 215 to 241) when closing.
- **Song changes.** The background's fade is 500 ms (was 1200). In the window it halves the drawing of a song change on the rig (2.5 → 1.2 s of compositor time in the 2 s after a skip, both themes); in the fullscreen player, whose background always moves, it makes no difference.
- **Counting frames.** Chromium can report one frame twice: the compositor's part on time, the main thread's part in the picture of a later frame. `panel-trace-analysis.mjs` joins them by `frame_sequence` and makes intervals only between different pictures; 0.7.4's tool counted reports, so its numbers can't be compared with these.
- **Endpoint layout** (applying the final width once and moving every card from its old place) came in 0.8.0: see above.
