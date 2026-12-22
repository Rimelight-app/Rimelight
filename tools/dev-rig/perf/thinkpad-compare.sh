#!/bin/bash
# One command for a real computer (0.7.5): builds the last release and this
# checkout, sets up the test server with its generated music, and compares
# the right-hand panel in both, in your real desktop session.
#
# Usage, from the root of this checkout:
#   bash tools/dev-rig/perf/thinkpad-compare.sh
#   BASE=v0.7.4   the version to compare with
#   WORK=~/rimelight-compare   everything goes here; delete it afterwards
#   QUICK=1       one session on Albums only, without the A/A control
#   N, PAGES, SESSIONS, COLD…  as in thinkpad-panel-bench.sh
#
# It never touches your Rimelight profile, your music or your server: the
# test app has profiles of its own, and the test server listens on this
# computer only (127.0.0.1:4533, stopped again at the end).
# Don't use the computer while it runs: the windows must stay in front.
# Fedora: sudo dnf install nodejs pnpm ffmpeg python3-pillow git curl
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
BASE="${BASE:-v0.7.4}"
WORK="${WORK:-$HOME/rimelight-compare}"
export RIG="$WORK/rig"
for x in node pnpm ffmpeg python3 git curl; do
  command -v "$x" >/dev/null || { echo "Please install $x first." >&2; exit 2; }
done
[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || { echo "Run this in your desktop session." >&2; exit 2; }
if curl -s -m 3 -o /dev/null http://127.0.0.1:4533/; then
  echo "Something already answers on port 4533 of this computer. Stop it first." >&2
  exit 2
fi
mkdir -p "$WORK"

build() { # folder, commit
  if [ ! -d "$1" ]; then git -C "$ROOT" worktree add --detach "$1" "$2"; else git -C "$1" checkout -q --detach "$2"; fi
  local now; now="$(git -C "$1" rev-parse HEAD)"
  if [ "$(cat "$1/out/.built" 2>/dev/null)" = "$now" ]; then return; fi
  echo "Building $2…"
  (cd "$1" && pnpm install --frozen-lockfile && RIMELIGHT_PERF_NAMES=1 pnpm electron:build) >"$WORK/build-$(basename "$1").log" 2>&1 \
    || { tail -20 "$WORK/build-$(basename "$1").log" >&2; exit 1; }
  echo "$now" >"$1/out/.built"
}
git -C "$ROOT" rev-parse -q --verify "$BASE^{commit}" >/dev/null || git -C "$ROOT" fetch https://github.com/Rimelight-app/Rimelight "refs/tags/$BASE:refs/tags/$BASE"
build "$WORK/a" "$BASE"
build "$WORK/b" "$(git -C "$ROOT" rev-parse HEAD)"

# The test server and its music (about ten minutes the first time).
stop_server() { pkill -f "$RIG/nd/navidrome" 2>/dev/null || (cd "$RIG/nd" 2>/dev/null && for p in $(pgrep -x navidrome || true); do [ "$(readlink "/proc/$p/cwd")" = "$RIG/nd" ] && kill "$p"; done) || true; }
trap stop_server EXIT
RIG="$RIG" bash "$HERE/../setup.sh" </dev/null >"$WORK/setup.log" 2>&1
if [ ! -d "$RIG/music/big" ]; then
  echo "Writing the big test library…"
  python3 "$HERE/../make_big_library.py" "$RIG/music/big" "$RIG/local" >>"$WORK/setup.log" 2>&1
fi
api() { curl -s "http://127.0.0.1:4533/rest/$1?u=admin&p=test1234&v=1.16.1&c=rig&f=json${2:-}"; }
api startScan "&fullScan=true" >/dev/null
echo "Scanning it…"
sleep 3
while api getScanStatus | grep -q '"scanning":true'; do sleep 3; done

STAMP="$(date +%F-%H%M)"
if [ "${QUICK:-}" = 1 ]; then
  export SESSIONS="${SESSIONS:-1}" COLD="${COLD:-0}" INPUTS="${INPUTS:-script}" OVERHEAD="${OVERHEAD:-0}" PAGES="${PAGES:-albums}" N="${N:-6}"
else
  echo "First the same build against itself: how much two equal builds differ."
  A="$WORK/a" B="$WORK/a" OUT="$WORK/results-$STAMP-control" SESSIONS=2 COLD=0 INPUTS=script OVERHEAD=0 PAGES=albums N="${N:-12}" bash "$HERE/thinkpad-panel-bench.sh" || true
fi
A="$WORK/a" B="$WORK/b" OUT="$WORK/results-$STAMP" N="${N:-12}" PAGES="${PAGES:-albums home album artist playlist}" bash "$HERE/thinkpad-panel-bench.sh"
