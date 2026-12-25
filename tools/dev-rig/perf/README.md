# Measuring and breakage scripts

The harness behind the 0.6.1 release (rebuilt from the 0.6.1 audit report).
Each script starts the **built** app (`pnpm electron:build`) against the rig's
Navidrome, clicks through it like a user, and prints what it measured. Results
are also written to `$RIG/perf-results/` as JSON. They're slow (minutes), so
most of them aren't in CI; `targets.mjs --check` is (job `speed`).

`make_big_library.py` and `fault-proxy.mjs` also work on their own, without
Electron or the rest of this folder. Rimelight for Android uses them from an
emulator (see below).

## Setup

Needs Node 22, pnpm, ffmpeg, python3 with Pillow, xvfb-run, openbox,
dbus-run-session and (for `ENGINE=mpv`) mpv.

```bash
pnpm install && pnpm electron:build
(cd tools/dev-rig && npm install)           # playwright-core, pngjs

# Navidrome 0.64.2 + the big library (about 15 s to write, 3 min to scan)
RIG=/tmp/rimelight-rig
mkdir -p $RIG/nd/data && (cd $RIG/nd && curl -sL https://github.com/navidrome/navidrome/releases/download/v0.64.2/navidrome_0.64.2_linux_amd64.tar.gz | tar xz)
python3 tools/dev-rig/make_big_library.py $RIG/music $RIG/local
#   navidrome.toml as in tools/dev-rig/setup.sh, with MusicFolder = $RIG/music
RIG=$RIG tools/dev-rig/navidrome.sh
curl "http://127.0.0.1:4533/rest/startScan?u=admin&p=test1234&v=1.16.1&c=rig"
```

`make_big_library.py MUSIC [LOCAL] [--artists 2000] [--albums 5000] [--songs-per-album 10]`
writes 50 538 short tagged MP3s (5 006 albums, 2 004 artists, every 50th album
without a cover) plus:

| What | For |
|---|---|
| "Big Playlist 10000", "Playlist 300" (`.m3u`, imported by Navidrome) | big tables |
| "Big Album" (500 songs), "Three Discs" (3 × 8) | big tables, disc headers |
| "Three Hours" (one 3-hour song) | fullscreen, idle |
| "Fault Test" (5 real 20 s songs) | fault proxy cases |
| "Audit Test / Comment Injection" (a script in the comment tag; a normal comment with a link) | sanitizer |
| "Names" (Cyrillic, Japanese, Hebrew, Arabic, emoji, 300 characters) | layout |
| `LOCAL/`: 20 real songs and 5 corrupt files | "Music on this computer" |

## Running

All from `tools/dev-rig`. `xrun.sh` runs a script under Xvfb + openbox with a
session bus and starts Navidrome if needed.

Common settings (environment): `PROFILE=normal|cpu4|nogpu` (`cpu4` slows only
the renderer's JavaScript, through CDP), `ENGINE=html|mpv`, `SIZE=1920x1080`,
`USERDATA=<profile dir>`, `FRESH=1` (empty profile),
`RIMELIGHT_APP=<another build>` and `ELECTRON_BIN=<its electron>` to measure
an older version (e.g. a `git worktree` of `v0.6.0`).

| Script | Measures / checks | Command |
|---|---|---|
| `scenarios.mjs` (0.7.1) | The 8 speed scenarios of 0.7.1 (Albums grid and 10 000-song playlist scrolling, Queue/Lyrics panels, fullscreen, song changes, tooltips and menus, window resize, 30 s idle) in Glass and Liquid Glass at 100 % and 150 %: long animation frames, main-thread time per frame (script / style / layout / paint, from the trace), React renders, localStorage writes, lens maps. One JSON report. Build with `RIMELIGHT_PERF_NAMES=1 pnpm electron:build` so components keep their names. `THEMES`, `SCALES`, `ONLY=1,2`, `REPEAT`, `OUT` | `OUT=perf/run.json perf/xrun-scenarios.sh` |
| `bigopen.mjs` | Opening a big table: ms until rows show, longest task, rows rendered at most, renderer peak memory. `TARGET=playlist` (10 000), `album500`, `playlist300`, `multidisc`; `FROM=home|albums|genres`; `OPENS=3` | `TARGET=playlist perf/xrun.sh node perf/bigopen.mjs` |
| `tables.mjs` | The 10 000-song playlist scrolls to its end; Back/Forward scroll; search in a playlist; disc headers; row context menu; selection | `perf/xrun.sh node perf/tables.mjs` |
| `fullscreen.mjs` | Fullscreen player: frames per second, CPU of each process (GPU process included, % of one core). `VARIANT=asis|noblur|blur` | `SIZE=1920x1080 perf/xrun.sh node perf/fullscreen.mjs` |
| `fs-pixels.mjs` | Pixel comparison of the fullscreen sheet with its blur forced on, off and as built, on a frozen clock: open animation, still, song change. Screenshots in `$RIG/perf-results/fs-pixels/` | `SIZE=1280x720 perf/xrun.sh node perf/fs-pixels.mjs` |
| `requests.mjs` | Requests counted at the server (through the fault proxy): Stats left after 1 s, Stats heap peak, Stats with a dropped page, Albums after 5 pages and Back, covers for the media controls over 60 s and 10 play/pauses. `SCENARIO=stats|albums|media|all` | `perf/xrun.sh node perf/requests.mjs` |
| `imgcache.mjs` | Blob URLs and main-process memory while scrolling Albums (the old "Cache images" setting). `COMMENT=1`: the comment-injection album, `window.open` / `location.href` with `shell.openExternal` stubbed | `COMMENT=1 perf/xrun.sh node perf/imgcache.mjs` |
| `csp.mjs` | Every view, settings page and panel with the console open: CSP violations and page errors; an HLS animated cover through hls.js; a faked update's release notes. Once per engine | `ENGINE=mpv perf/xrun.sh node perf/csp.mjs` |
| `startup.mjs` | Startup JS (from the built `index.html`), main start → first paint and → home covers, renderer reload → first paint, `mpv --version` runs during launch | `PROFILE=cpu4 perf/xrun.sh node perf/startup.mjs` |
| `break.mjs` | Fault cases, PASS/FAIL: 404 on song 3, three 404s, server down mid-queue, corrupt local file first, page errors (500 / bad JSON / 40 / 70), start with the server off, last song ends. `CASES=…` | `ENGINE=html perf/xrun.sh node perf/break.mjs` |
| `covers.mjs` | Songs without a cover: media-controls artwork and console warnings | `perf/xrun.sh node perf/covers.mjs` |
| `handoff-quit.mjs` | Desktop saves, a fake ClearPlay-Android saves after it, the desktop quits untouched: the server keeps the phone's queue | `perf/xrun.sh node perf/handoff-quit.mjs` |
| `radio.mjs` | Start radio from a song, an album, an artist and Ctrl+K; nothing found keeps the queue | `ENGINE=mpv perf/xrun.sh node perf/radio.mjs` |

Not rebuilt from the audit (their fixes weren't in 0.6.1): the idle CPU
matrix, the React re-render counter, the memory soak and the local-library
scan timings.

## Fault proxy (also for Rimelight for Android)

Plain Node 18+, no dependencies. It sits between a client and a real server
and breaks chosen requests.

```bash
node perf/fault-proxy.mjs --listen 127.0.0.1 --port 4534 \
  --upstream http://127.0.0.1:4533 --rule 'stream:id=<songId>:404'
# or: FAULT_LISTEN, FAULT_PORT, FAULT_UPSTREAM, FAULT_RULES='["getAlbum:500"]'
node perf/fault-proxy.mjs --help
```

Rules: `ENDPOINT[:key=value...]:ACTION[:times=N][:after=N]`, where ACTION is an
HTTP status, `badjson`, `errorNN` (a Subsonic error, e.g. `error40`,
`error70`), `drop`, `hang`, `delay=MS` or `down` (every request dropped, like
the server being off). `*` matches every endpoint. Examples:
`getAlbum:500`, `search3:drop:after=3`, `'*:down'`.

Change the rules while a test runs: `POST /__fault/rules` with a JSON array,
`POST /__fault/clear`, `GET /__fault/log` (requests per endpoint, faults
applied, the last 5 000 requests), `POST /__fault/log/reset`.

**Android emulator:** the emulator reaches the computer at `10.0.2.2`. Start
the proxy with `--listen 0.0.0.0 --port 4534` and log the app in to
`http://10.0.2.2:4534`. `make_big_library.py` needs nothing but Python, Pillow
and ffmpeg: point Navidrome at its output as above.

## 0.7.4 checks (panel, grid, queue, lyrics, window)

All run from `tools/dev-rig` against a built app (`RIMELIGHT_APP=<dir>` for
another build); `REPORT_ONLY=1` prints the numbers without failing, for
baselines. Under Xvfb they check behaviour and CPU-side work only: they say
nothing about frames presented on a real display, GPU time or power.

| Script | What it checks |
|---|---|
| `perf/panel-trace.mjs` | Each panel open/close traced on its own: main-thread script/style/layout/paint, layouts and style elements, raster, Viz draw, React commits and where they started, the heaviest frames, and Chromium's frame reporter (presented/dropped frames, presentation-interval P50/P95/P99). `THEME`, `PAGE=albums\|home\|album\|artist\|playlist`, `N`, `SIZE`, `TAB=lyrics`, `PLAY=1`, `JSON=1` (rewritten in 0.7.5, see below); diagnostic `PROBE=fixedinset\|nopanel\|noimg\|noshadow\|nogradient\|noheaderblur\|nocards`. |
| `perf/thinkpad-panel-bench.sh` | Runs panel-trace, panel-phases and the reversal check for two builds on a real Linux desktop (no Xvfb), both themes, four pages, A/B order randomised; records power source and profile; writes `summary-<power>.md` via `perf/panel-bench-summary.mjs`. |
| `perf/panel-soak.mjs` | Panel toggles in stages (0.7.5: warm, 10, 100, 500), each measured at rest after leaving the page: heap, DOM nodes, detached nodes, listeners, lens filters, animations and memory per process. `THEME`, `TAB=queue\|lyrics\|both`, `STAGES`, `OUT`. |
| `perf/panel-shots.mjs` | Settled screenshots (4 pages × 2 themes × closed/open/reclosed) for `perf/pixel-diff.mjs` between builds. |
| `perf/panel-phases.mjs` | The right-hand panel phase by phase, opening and closing separately, per tab, first use and repeats: when the slide direction is decided (`data-shown`), the transform transition's run/end/cancel, the page inset's end, the Liquid Glass hand-over (`data-settled`), grid width writes, long tasks and frame intervals up to 300 ms after the end. `THEME`, `PAGE=albums\|home\|playlist\|album`, `N`, `TAIL`. `panel-open.mjs` is kept as it was. |
| `e2e-panel-close-reversals.mjs` | Reopening while the panel closes (seeked to 25/50/80 % of the closing transition) reverses with no frame in between; opposite tab during the close, close during preparation, 8 alternating clicks. |
| `e2e-grid-sync.mjs` | Album cards and the page width in the same frame while the panel slides, measured inside the frame's ResizeObserver broadcast (a read from rAF or a task can sample the transition at another time). Also after a theme switch on the page, and scroll restoration including a return to the top. |
| `e2e-queue-cancel.mjs` | Queue drag: pointercancel, Escape and window blur leave the queue unchanged; release moves once; a duplicated song keeps the playing copy; animation-frame requests while the pointer is still. |
| `e2e-sticky-title.mjs` | Glass album title fade: settled opacities at 0/30/165/232.5/300 px both ways, and no height reads while scrolling with stable geometry. |
| `perf/lyrics-wheel.mjs` | Script/style/layout time for 120 wheel events over 40, 400 and 2 000 synced lines (`LINES=`), served through a route. |
| `e2e-native-state.mjs` | Player-state messages to the main process (tray, taskbar) for reorders and play/pause. |
| `e2e-perf-display.mjs` | Performance info ignores the removed `ELECTRON_OZONE_PLATFORM_HINT`; `displayEstimated` and GPU status fields. |
| `e2e-window-restore.mjs` | Window size across restarts at a forced scale (`SCALE=1.5`, `RESTARTS=4`). |
| `e2e-command-filter.mjs` | Elements with a live backdrop filter in the Ctrl+K menu, and whether one sits inside another (`SHOTS=<dir>` saves the dialog for `perf/pixel-diff.mjs`). |
| `liquid-perf.mjs EXP=nosample\|nolensboth` | Isolation controls for the settled gutter sample filter (`nolens` stops only the live filter). The run prints which filters are on and refuses to measure if the intended part is still on. |
| `lyrics-sync-unit.mjs` | Which lyrics text counts as synced (CI). |

## 0.7.5 checks

### Comparing two builds on a real desktop

```bash
# A and B: built checkouts (RIMELIGHT_PERF_NAMES=1 pnpm electron:build in each)
A=~/rimelight-0.7.4 B=~/rimelight-0.7.5 RIG=/tmp/rimelight-rig N=12 \
  PAGES="albums home album artist playlist" \
  bash tools/dev-rig/perf/thinkpad-panel-bench.sh
```

It uses its own profiles and the rig's server on port 4533, and stops if
something else answers there. The whole plan is written to `manifest.json`
first; a cell that fails or never runs is listed as incomplete and the exit
status is 1. Blocks alternate A B / B A. `summary.md` has one table per
theme, page and tab, with the first use, repeats, reversals, tab changes and
new processes apart. Run it with `A` and `B` pointing at two builds of the
same commit first: that is how much two identical builds differ.
A quick look: `SESSIONS=1 COLD=0 INPUTS=script OVERHEAD=0 PAGES=albums N=6`
(ten runs).

`perf/thinkpad-compare.sh` does all of it in one go on a computer that has
nothing set up yet: both checkouts, their builds, the rig with both
libraries, the A/A control and the comparison.

Traces hold server addresses. They are not kept unless `RAW=<dir>` is set.

### Scripts

| Script | What it checks |
|---|---|
| `perf/panel-trace.mjs` | One trace per press; each step marked in it (input, intent, content, slide start and end, lens hand-over, grid commit). The panel's content is checked before anything is measured. Frames are joined by sequence number; what a trace doesn't have is null. `KIND=cold`, `INPUT=pointer\|keyboard`, `TRACE=0` (overhead), `BREAK=…` (a deliberate failure). |
| `perf/panel-bench.mjs`, `perf/panel-bench-summary.mjs` | The runner and the tables behind `thinkpad-panel-bench.sh`. |
| `perf/fs-trace.mjs` | The same for the fullscreen player. `COVER=0`: the sheet alone, without the travelling cover. |
| `perf/song-change.mjs` | Drawing and raster work in the 2 s after a skip. `WHERE=page\|full`. |
| `perf/record.mjs` | Short films and every different picture in them. `WHAT=panel,cover,turn,seek,undo,tabs,lyrics`. Needs ffmpeg. |
| `look-audit.mjs` | The main screens with long Bulgarian titles over a bright, a near-black and a missing cover: unnamed controls, small targets, contrast measured on the pixels behind each text. `SCALE`, `ZOOM`, `SIZE2`. |
| `e2e-grid-anchor.mjs` | The first visible album stays while the panel opens, closes and turns round, while the user scrolls, across a column breakpoint; Back returns to the album, its place and the focus. |
| `e2e-panel-focus.mjs` | Focus out of and back into the panel, Escape, reduced motion half-way, 25 random runs of clicks, theme and size changes in the middle of a slide. |
| `e2e-cover-flight.mjs` | The cover's path against the reference curve, both ends within 1 px at any `SCALE`, turning round, what stays and why, `CYCLES=100`. |
| `e2e-queue-undo.mjs`, `e2e-seek.mjs` | One entry out and back; one seek per gesture, counted at the player. |
| `e2e-lyrics-browse.mjs`, `e2e-backdrop-race.mjs`, `e2e-loading.mjs` | Reading ahead; covers that arrive late, never or in the wrong order; failed, slow and mixed-up answers. |
| `e2e-escape-layers.mjs`, `e2e-library-tabs.mjs` | One level per Escape and Back; the tabs' corners at 100, 125 and 150 %. |

Scripts that expect the small library only (`e2e.mjs`, `e2e-local.mjs`,
`e2e-lyrics-refresh.mjs`, `e2e-mpv.mjs`) need a rig made by `setup.sh` alone;
with the big library added they fail on the counts.

## A new build on a real computer (0.8.0)

`perf/laptop-test.sh prepare`, then `perf/laptop-test.sh measure`: builds the
last release and this checkout, reads the big test library into a server of its
own, and measures both in your desktop session: pictures per second while
scrolling and while the Queue slides (`laptop-frames.mjs`), four traces by the
app's own recorder, and the table of targets (`targets.mjs`). Everything stays
in one folder; profiles, music and servers of your own are never touched.
