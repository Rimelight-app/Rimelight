#!/bin/bash
# Right-hand panel benchmark for a real machine (written for the ThinkPad
# E14 Gen 2, Fedora GNOME Wayland, Iris Xe; works on any Linux desktop
# session). Runs two builds against the same disposable Navidrome rig in the
# real session (no Xvfb), both themes, Albums / Home / Big Album / the
# 10 000-song playlist, opens and closes the Queue panel with a Chromium
# trace per action, plus the rAF phase harness and the reversal checks.
#
# Nothing here touches your real Rimelight profile, library or settings:
# every run uses a fresh profile under $RIG.
#
# Usage (from the repository root, after building both checkouts):
#   A=/path/to/rimelight-0.7.3 B=/path/to/rimelight-0.7.4 \
#     tools/dev-rig/perf/thinkpad-panel-bench.sh
# Optional: RIG=$HOME/rl-rig  N=8  PAGES="albums home album playlist"
#           OUT=$HOME/rl-bench-$(date +%F-%H%M)
#
# Run it once plugged in and once on battery (same power profile), with the
# screen at the usual brightness and nothing else running. The power source
# is recorded in each result.
#
# Prerequisites (Fedora): sudo dnf install nodejs pnpm ffmpeg python3-pillow
#   then once: RIG=$HOME/rl-rig tools/dev-rig/setup.sh
#   and the big library: python3 tools/dev-rig/make_big_library.py \
#     $RIG/music/big $RIG/local && \
#     curl "http://127.0.0.1:4533/rest/startScan?u=admin&p=test1234&v=1.16.1&c=rig&fullScan=true"
#   (wait for the scan: about 3–10 minutes)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
RIG="${RIG:-$HOME/rl-rig}"
N="${N:-8}"
PAGES="${PAGES:-albums home album playlist}"
OUT="${OUT:-$HOME/rl-bench-$(date +%F-%H%M)}"
: "${A:?set A to the 0.7.3 checkout (built with pnpm electron:build)}"
: "${B:?set B to the 0.7.4 checkout (built with pnpm electron:build)}"
export RIG
mkdir -p "$OUT"
"$HERE/../navidrome.sh" >/dev/null

power=unknown
for ac in /sys/class/power_supply/A{C,DP}*/online; do
  [ -r "$ac" ] && { [ "$(cat "$ac")" = 1 ] && power=ac || power=battery; break; }
done
{
  echo "date: $(date -Is)"
  echo "power: $power"
  echo "power-profile: $(powerprofilesctl get 2>/dev/null || echo unknown)"
  echo "session: ${XDG_SESSION_TYPE:-?} ${XDG_CURRENT_DESKTOP:-?}"
  echo "kernel: $(uname -r)"
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2-)"
  echo "gpu: $(lspci 2>/dev/null | grep -iE 'vga|3d' | head -1 | cut -d: -f3-)"
  echo "mesa: $(glxinfo -B 2>/dev/null | grep -m1 'OpenGL version' | cut -d: -f2- || echo unknown)"
  echo "A: $(git -C "$A" rev-parse --short HEAD 2>/dev/null) $(node -p "require('$A/package.json').version")"
  echo "B: $(git -C "$B" rev-parse --short HEAD 2>/dev/null) $(node -p "require('$B/package.json').version")"
} | tee "$OUT/system-$power.txt"

cd "$HERE/.."
run() { # build theme page
  local dir; [ "$1" = A ] && dir="$A" || dir="$B"
  RIMELIGHT_APP="$dir" THEME="$2" PAGE="$3" N="$N" JSON=1 SIZE=1920x1080 \
    node perf/panel-trace.mjs > "$OUT/trace-$power-$1-$2-$3.txt" 2>&1 || echo "  (failed: see $OUT/trace-$power-$1-$2-$3.txt)"
}
for page in $PAGES; do
  for theme in glass liquid-glass; do
    # Alternate the order between pages so neither build always goes first.
    order="A B"; [ $(( RANDOM % 2 )) = 1 ] && order="B A"
    for build in $order; do
      echo "$power  $build  $theme  $page"
      run "$build" "$theme" "$page"
    done
  done
done
for build in A B; do
  dir="$A"; [ "$build" = B ] && dir="$B"
  for theme in glass liquid-glass; do
    RIMELIGHT_APP="$dir" THEME="$theme" PAGE=albums N="$N" node perf/panel-phases.mjs \
      > "$OUT/phases-$power-$build-$theme.txt" 2>&1 || true
  done
  RIMELIGHT_APP="$dir" REPORT_ONLY=1 node e2e-panel-close-reversals.mjs \
    > "$OUT/reversals-$power-$build.txt" 2>&1 || true
done
node perf/panel-bench-summary.mjs "$OUT" > "$OUT/summary-$power.md"
echo
echo "Done. Summary: $OUT/summary-$power.md  (raw results in $OUT)"
echo "For presented-frame evidence, also record one 10-second trace from the"
echo "app itself (Settings > About > Performance info > Record) while opening"
echo "and closing the panel, and open it in https://ui.perfetto.dev"
