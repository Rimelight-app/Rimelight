#!/bin/bash
# The test of a new build on a real computer (0.8.0), next to the last
# release: real pictures per second, traces, and the table of targets, in your
# desktop session with its graphics chip.
#
#   laptop-test.sh prepare   builds both versions, writes the test music,
#                            reads it into a test server (20 to 40 minutes)
#   laptop-test.sh measure   waits 30 s, then measures (about 45 minutes); keep
#                            the window in front and don't touch the computer
#   laptop-test.sh probe     the short one (about 25 minutes): which part of
#                            Liquid Glass costs pictures, and the memory
#   laptop-test.sh pack      puts everything in $WORK/results into one small file
#                            in the Downloads folder (pack probe: only those)
#   laptop-test.sh stop      stops the test server
#
# Everything is in $WORK (default ~/rimelight-laptop-test; about 5 GB); delete
# that folder afterwards. It never touches a Rimelight or ClearPlay profile,
# your music or your server: the test apps get profiles of their own, look for
# old profiles in an empty folder, and only know the server on 127.0.0.1:4533.
#
# BASE=v0.7.5  the version to compare with    N=2  tries per target
# Fedora: sudo dnf install nodejs npm pnpm ffmpeg-free python3 python3-pillow git curl
# Arch, Omarchy: sudo pacman -S --needed nodejs npm pnpm ffmpeg python python-pillow git curl
#
# On a tiling desktop (Hyprland, sway) the window keeps the size of its tile.
# In Hyprland the test goes to an empty workspace by itself and comes back.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
BASE="${BASE:-v0.7.5}"
export WORK="${WORK:-$HOME/rimelight-laptop-test}"
export RIG="$WORK/rig"
OUT="$WORK/results"
OLD="$WORK/old"
NEW="$WORK/new"
PING='http://127.0.0.1:4533/rest/ping?u=admin&p=test1234&v=1.16.1&c=rig&f=json'
mkdir -p "$WORK" "$OUT"

own_server() { # the test server's process, by its folder; never another one
  local p
  for p in $(pgrep -x navidrome || true); do
    [ "$(readlink "/proc/$p/cwd")" = "$(readlink -f "$RIG")/nd" ] && echo "$p"
  done
  return 0
}
stop_server() { local p; for p in $(own_server); do kill "$p"; done; }
free_port() {
  if curl -s -m 3 -o /dev/null http://127.0.0.1:4533/ && [ -z "$(own_server)" ]; then
    echo "Another server answers on port 4533 of this computer. Nothing was started." >&2
    exit 2
  fi
}

build() { # folder, commit
  if [ ! -d "$1" ]; then git -C "$ROOT" worktree add -q --detach "$1" "$2"; else git -C "$1" checkout -q --detach "$2"; fi
  local now
  now="$(git -C "$1" rev-parse HEAD)"
  if [ "$(cat "$1/out/.built" 2>/dev/null)" = "$now" ]; then echo "$2 is built"; return; fi
  echo "Building $2 …"
  # Electron itself comes with its first start only; the tests need it now.
  if ! (cd "$1" && pnpm install --frozen-lockfile && node node_modules/electron/install.js && [ -x node_modules/electron/dist/electron ] && RIMELIGHT_PERF_NAMES=1 pnpm electron:build) >"$WORK/build-$(basename "$1").log" 2>&1; then
    tail -25 "$WORK/build-$(basename "$1").log" >&2
    exit 1
  fi
  echo "$now" >"$1/out/.built"
}

prepare() {
  local x missing=""
  for x in node npm pnpm ffmpeg python3 git curl; do command -v "$x" >/dev/null || missing="$missing $x"; done
  python3 -c 'import PIL' 2>/dev/null || missing="$missing python-pillow"
  [ -z "$missing" ] || { echo "Missing:$missing" >&2; exit 2; }
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' \
    || { echo "Node.js $(node --version) is too old: 22.12 or newer is needed." >&2; exit 2; }
  free_port
  git -C "$ROOT" rev-parse -q --verify "$BASE^{commit}" >/dev/null || git -C "$ROOT" fetch -q origin "refs/tags/$BASE:refs/tags/$BASE"
  build "$OLD" "$BASE"
  build "$NEW" "$(git -C "$ROOT" rev-parse HEAD)"
  (cd "$HERE/.." && npm install --silent --no-audit --no-fund)
  echo "Test music and server …"
  bash "$HERE/../rig-big.sh"
  echo "PREPARED"
}

space_back=""
to_space() { # Hyprland's own way since 0.55, then the one before
  hyprctl eval "hl.dispatch(hl.dsp.focus({ workspace = \"$1\" }))" 2>/dev/null | grep -qx ok \
    || hyprctl dispatch workspace "$1" 2>/dev/null | grep -qx ok
}
own_space() { # Hyprland: an empty workspace, so the window gets the whole screen
  [ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ] && command -v hyprctl >/dev/null || return 0
  space_back="$(hyprctl activeworkspace -j 2>/dev/null | python3 -c 'import json, sys; print(json.load(sys.stdin)["id"])' 2>/dev/null || true)"
  to_space empty || echo "WARNING  no empty workspace: switch to one yourself now." >&2
  trap space_home EXIT
}
space_home() {
  [ -z "$space_back" ] || to_space "$space_back" || true
  space_back=""
}

ready() { # server, folders and the computer's description
  [ -n "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ] || { echo "Run this in your desktop session." >&2; exit 2; }
  [ -f "$NEW/out/.built" ] && [ -f "$OLD/out/.built" ] || { echo "Run prepare first." >&2; exit 2; }
  free_port
  "$HERE/../navidrome.sh" >/dev/null
  curl -s -m 5 "$PING" | grep -q '"status":"ok"' || { echo "The test server doesn't answer." >&2; exit 1; }
  # The apps look for old profiles here, not in ~/.config.
  mkdir -p "$WORK/config"
  export XDG_CONFIG_HOME="$WORK/config"
  {
    echo "date: $(date -Is)"
    echo "old: $BASE  new: $(git -C "$NEW" rev-parse --short HEAD)"
    echo "session: ${XDG_SESSION_TYPE:-?} ${XDG_CURRENT_DESKTOP:-?}"
    echo "kernel: $(uname -r)"
    echo "cpu: $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2-), $(nproc) threads"
    echo "memory: $(grep MemTotal /proc/meminfo | tr -s ' ' | cut -d' ' -f2-)"
    echo "gpu: $(lspci 2>/dev/null | grep -iE 'vga|3d|display' | head -1 | cut -d: -f3- || true)"
    echo "power profile: $(powerprofilesctl get 2>/dev/null || echo unknown)"
    echo "on mains: $(cat /sys/class/power_supply/A*/online 2>/dev/null | head -1 || echo unknown)"
  } | tee "$OUT/system.txt"
  echo "Starts in ${WAIT:-30} seconds."
  sleep "${WAIT:-30}"
  own_space
  cd "$HERE/.."
}
ending() {
  echo "on mains at the end: $(cat /sys/class/power_supply/A*/online 2>/dev/null | head -1 || echo unknown)" >>"$OUT/system.txt"
  stop_server
  space_home
}

probe() {
  OUT="$OUT/probe"
  mkdir -p "$OUT"
  ready
  local failed=0
  export BUILDS="${BASE#v}=$OLD new=$NEW"
  echo "== 1 of 2: the Queue panel"
  OUT="$OUT" node perf/laptop-probe.mjs 2>&1 | tee "$OUT/probe.log" || failed=1
  echo "== 2 of 2: memory"
  rm -rf "$RIG"/userdata-memory-*
  OUT="$OUT/memory.json" node perf/memory.mjs 2>&1 | tee "$OUT/memory.log" || failed=1
  ending
  [ "$failed" = 0 ] && echo "PROBED" || echo "PROBED, with problems (see above)"
}

measure() {
  ready
  local failed=0
  echo "== 1 of 2: pictures on the screen, and traces"
  BASE="$OLD" NEW="$NEW" OUT="$OUT" node perf/laptop-frames.mjs 2>&1 | tee "$OUT/frames.log" || failed=1
  echo "== 2 of 2: the targets"
  SIZE="${SIZE:-1440x900}" node perf/targets.mjs --app "$NEW" --base "$OLD" --n "${N:-2}" \
    --only "${ONLY:-albums-scroll,albums-scroll-glass,songs-scroll,queue-scroll,fullscreen-style,playlist-10000,skip-300,skip-10000,settings-first,settings-again,panel-layouts,memory,memory-start,cpu-glass,cpu-liquid}" \
    --out "$OUT/targets.json" 2>&1 | tee "$OUT/targets.log" || failed=1
  ending
  [ "$failed" = 0 ] && echo "MEASURED" || echo "MEASURED, with problems (see above)"
}

pack() {
  local to
  to="$(xdg-user-dir DOWNLOAD 2>/dev/null || echo "$HOME/Downloads")/rimelight-laptop-results.zip"
  python3 - "$OUT${1:+/$1}" "$to" <<'PY'
import os, sys, zipfile
src, to = sys.argv[1:]
with zipfile.ZipFile(to, 'w', zipfile.ZIP_LZMA) as z:
    for folder, _, names in os.walk(src):
        for n in sorted(names):
            f = os.path.join(folder, n)
            z.write(f, os.path.relpath(f, src))
print(f'{to}  ({os.path.getsize(to) / 1e6:.0f} MB)')
PY
}

case "${1:-}" in
  prepare) prepare ;;
  measure | probe)
    # Keeps the screen on meanwhile: GNOME's own way, or what hypridle listens to.
    if [ -z "${AWAKE:-}" ] && command -v gnome-session-inhibit >/dev/null; then
      AWAKE=1 exec gnome-session-inhibit --inhibit idle:suspend --reason "Rimelight is being measured" bash "$0" "$1"
    elif [ -z "${AWAKE:-}" ] && systemd-inhibit --what=idle true 2>/dev/null; then
      AWAKE=1 exec systemd-inhibit --what=idle:sleep --why="Rimelight is being measured" bash "$0" "$1"
    fi
    "$1"
    ;;
  pack) pack "${2:-}" ;;
  stop) stop_server ;;
  *) awk 'NR > 1 && !/^#/ { exit } NR > 1' "$0"; exit 2 ;;
esac
