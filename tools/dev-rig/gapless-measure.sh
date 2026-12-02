#!/bin/bash
# Gapless, keep-awake and playback-CPU measurements (see gapless-measure.mjs).
# Usage: ENGINE=mpv|html tools/dev-rig/gapless-measure.sh gaps|keepawake|cpu [arg]
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/navidrome.sh" >/dev/null
cd "$HERE" && dbus-run-session -- xvfb-run -a -s "-screen 0 1920x1080x24" node gapless-measure.mjs "$@" 2>&1 \
  | grep -v "Failed to set fd limit"
