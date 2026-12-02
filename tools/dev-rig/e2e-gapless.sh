#!/bin/bash
# Gapless playback and keep-awake on the built app (see e2e-gapless.mjs).
# Usage: ENGINE=mpv|html tools/dev-rig/e2e-gapless.sh [filter]
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/navidrome.sh" >/dev/null
cd "$HERE" && dbus-run-session -- xvfb-run -a -s "-screen 0 1920x1080x24" node e2e-gapless.mjs "$@" 2>&1 \
  | grep -E "^(PASS|FAIL)|passed,|Error"
