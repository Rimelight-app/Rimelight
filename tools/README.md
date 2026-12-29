# Tools

Developer scripts. None of these are part of the app build.

| Path | What it does |
|---|---|
| `dev-rig/setup.sh` | Local Navidrome (`ND=old` or `new`, the versions stand in `dev-rig/get-navidrome.sh`) + generated test library (4 albums, 29 tracks, covers, `.lrc` lyrics, plus 5 FLACs from 44.1/16 to 192/24) + Playwright driver. `RIG=/tmp/rimelight-rig tools/dev-rig/setup.sh`; login admin / test1234 at `http://127.0.0.1:4533`. Needs ffmpeg, python3 (pillow, mutagen), node, xvfb-run. |
| `dev-rig/run.sh` | Screenshots of the built app (`pnpm electron:build` first): `tools/dev-rig/run.sh /tmp/shots go=/library/albums clicktext="Neon Tides" shot=album`. Steps: `go= click= clicktext= dblclicktext= rclicktext= hover= mouse= clickat= jitterclick= key= wait= shot= snap= eval= mainjs=`; `SCALE=2` for 2x. |
| `dev-rig/e2e.sh` | Automated click-through test of the built app against the rig: plays, skips, seeks, likes, rates, uses the song menus, drags in the queue, the fullscreen player, navigation, settings. Prints PASS/FAIL per check; `tools/dev-rig/e2e.sh "queue"` runs only matching checks. |
| `dev-rig/e2e-local.sh` | Test of "music on this computer" with a fresh profile: adds a copy of the rig's music folder, connects from the login page, then checks browsing, playback, seeking, lyrics, likes, ratings, search, playlists, rescans and a restart. |
| `dev-rig/soak.mjs` | Long-run check of the fullscreen player: `xvfb-run -a node tools/dev-rig/soak.mjs <minutes>` logs FPS, JS heap, DOM nodes, listeners and GPU-process CPU each minute (`EVERY=10` for every 10 s). |
| `dev-rig/e2e-mpv.sh` | Test of the mpv (bit-perfect) engine with a pretend SIMGOT EW200 DSP and laptop card (`dev-rig/fake-audio`: `/proc/asound` files and a fake `amixer`; the fake devices play on mpv's null output). Covers rates and conversion, quiet start, hardware volume, fixed/app volume, fallback when the device won't open, the output info and player-bar line, MPRIS, sleep timer, repeat-one. Needs mpv, dbus-run-session and gdbus. |
| `dev-rig/e2e-engine.mjs` | Engine choice: built-in is the default, choosing mpv asks for a restart, a missing mpv falls back with a message. `xvfb-run -a node tools/dev-rig/e2e-engine.mjs` |
| `dev-rig/e2e-m4a.mjs` | .m4a with the built-in engine against a fake server and real ffmpeg files: AAC plays as it is, ALAC as Opus, and an ALAC file that looks like AAC plays as Opus on the retry. `xvfb-run -a node tools/dev-rig/e2e-m4a.mjs` |
| `dev-rig/e2e-local-alac.mjs` | ALAC under "Music on this computer" with the real mpv: conversion to FLAC, seeking, the cache (also after a restart), two ALAC songs in a row with gapless, the message without mpv, the mpv engine. `dbus-run-session -- xvfb-run -a node tools/dev-rig/e2e-local-alac.mjs` |
| `dev-rig/e2e-radio-button.mjs` | The Start radio button at the top of album and artist pages against a fake server: where it sits, what a click does, disabled while offline. `xvfb-run -a node tools/dev-rig/e2e-radio-button.mjs` |
| `dev-rig/bitperfect-unit.mjs` | Unit checks: rate choice, output wording, volume mode, ALSA/amixer/pactl parsers. `node tools/dev-rig/bitperfect-unit.mjs` |
| `dev-rig/e2e-lyrics-refresh.mjs` | Lyrics added or changed on the server show without Clear Caches (0.6.8): a rig song with no lyrics, then a synced lyrics tag, then new text, then the server stopped, then a 0.6.7-style empty cache entry. `perf/xrun.sh node e2e-lyrics-refresh.mjs` (from `dev-rig`) |
| `dev-rig/lyrics-cache-unit.mjs` | The lyrics cache against a fake Navidrome 0.64.2 (no empty entries, v3 key, background check, failures never clear). `node tools/dev-rig/lyrics-cache-unit.mjs` (CI) |
| `dev-rig/e2e-queue-drag.mjs` | Queue panel: drag past the top and bottom, slow and fast, short and long queues; the list stays and the dragged row stays visible. `perf/xrun.sh node e2e-queue-drag.mjs` (from `dev-rig`) |
| `dev-rig/e2e-home-carousels.mjs` | Home carousels while the right-hand panel slides: the top carousel and a scrolled row stay exactly in place on every frame, autoplay keeps going, nothing re-measures while Home sits still. `perf/xrun.sh node e2e-home-carousels.mjs` (from `dev-rig`) |
| `dev-rig/queue-drag-unit.mjs` | Where the dragged queue row is drawn and lands (CI). |
| `dev-rig/perf/anim-frames.mjs` | Frame timings of the app's animations (right-hand panel over several pages, page change, Settings, fullscreen, menus, song change), before/after with `RIMELIGHT_APP=<other build>`; `PROFILE=cpu4`, `REDUCE=1`. |
| `fetch-mpv-windows.ps1` | Downloads the pinned official mpv build for Windows into `resources/mpv` (run before `pnpm build:win`; CI does it). |
| `dev-rig/navidrome.sh` | Starts the rig's Navidrome if it is down. |
| `make_logo.py` | Regenerates `build/icon.svg`, `public/rimelight-logo.svg` and every icon PNG/ICO from the logo geometry: `python3 tools/make_logo.py .` |
