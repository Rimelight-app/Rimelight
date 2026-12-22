#!/bin/bash
# Right-hand panel benchmark for a real machine (written for the ThinkPad
# E14 Gen 2, Fedora GNOME Wayland, Iris Xe; works on any Linux desktop
# session). Compares two built checkouts in the real session (no Xvfb): both
# themes, Queue and Lyrics, five pages, matched A/B and B/A blocks over three
# sessions, new processes for the cold open, real pointer and keyboard input,
# and one run without tracing.
#
# Nothing here touches your real Rimelight profile, library or settings:
# every run uses a fresh profile under $RIG and the rig's own Navidrome.
#
# Usage (from the repository root, after building both checkouts with
# RIMELIGHT_PERF_NAMES=1 pnpm electron:build):
#   A=/path/to/baseline B=/path/to/candidate RIG=$HOME/rl-rig N=12 \
#     bash tools/dev-rig/perf/thinkpad-panel-bench.sh
# First an A/A control: A and B two checkouts of the same commit.
# Shorter: PAGES="albums playlist" SESSIONS=1 COLD=2
# Other settings: perf/panel-bench.mjs. OUT=<dir> for the results.
#
# Run it once plugged in and once on battery, same power profile, screen at
# the usual brightness, nothing else running. A change of power source during
# a run is noticed and marks the cell incomplete. The exit status is 1 when
# anything is missing; the summary lists what.
#
# Prerequisites (Fedora): sudo dnf install nodejs pnpm ffmpeg python3-pillow
#   then once: RIG=$HOME/rl-rig tools/dev-rig/setup.sh
#   and the big library: python3 tools/dev-rig/make_big_library.py \
#     $RIG/music/big $RIG/local && \
#     curl "http://127.0.0.1:4533/rest/startScan?u=admin&p=test1234&v=1.16.1&c=rig&fullScan=true"
#   (wait for the scan: about 3–10 minutes)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export RIG="${RIG:-$HOME/rl-rig}"
export OUT="${OUT:-$HOME/rl-bench-$(date +%F-%H%M)}"
: "${A:?set A to the baseline checkout (built)}"
: "${B:?set B to the candidate checkout (built)}"
export A B
mkdir -p "$OUT"
# The rig's port must be the rig's own server, not a real Navidrome.
PING='http://127.0.0.1:4533/rest/ping?u=admin&p=test1234&v=1.16.1&c=rig&f=json'
if curl -s -m 3 -o /dev/null http://127.0.0.1:4533/ && ! curl -s -m 3 "$PING" | grep -q '"status":"ok"'; then
  echo "Port 4533 is another server (not this rig's). Stop it, or it would be tested against." >&2
  exit 2
fi
"$HERE/../navidrome.sh" >/dev/null
{
  echo "date: $(date -Is)"
  echo "power-profile: $(powerprofilesctl get 2>/dev/null || echo unknown)"
  echo "session: ${XDG_SESSION_TYPE:-?} ${XDG_CURRENT_DESKTOP:-?}"
  echo "kernel: $(uname -r)"
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2-)"
  echo "gpu: $(lspci 2>/dev/null | grep -iE 'vga|3d' | head -1 | cut -d: -f3- || true)"
  echo "mesa: $(glxinfo -B 2>/dev/null | grep -m1 'OpenGL version' | cut -d: -f2- || echo unknown)"
} | tee "$OUT/system.txt"
exec node "$HERE/panel-bench.mjs"
