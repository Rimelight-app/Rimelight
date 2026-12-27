#!/bin/bash
# Runs a Node script inside a real GNOME Shell that has no screen (0.8.1).
# Usage (as root, after make.sh, with the rig's server running):
#   gnome/run.sh noble|resolute|tenacious 100|125|150|200 gnome/e2e-mini-gnome.mjs
# The script sees this repo, the rig and the session; see session.mjs.
set -e
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
suite=$1 scale=$2 script=$(realpath "$3")
D=${GNOME_ROOT:-/var/tmp/rimelight-gnome}/$suite
RIG=${RIG:-/tmp/rimelight-rig}
app=${RIMELIGHT_APP:-$repo}
node=$(readlink -f "$(command -v node)")
share() {
  mkdir -p "$D$1"
  mountpoint -q "$D$1" || mount --bind "$1" "$D$1"
}
mountpoint -q "$D/proc" || mount -t proc proc "$D/proc"
mountpoint -q "$D/dev" || mount --bind /dev "$D/dev"
mountpoint -q "$D/dev/shm" || mount -t tmpfs tmpfs "$D/dev/shm"
mkdir -p "$D/dev/pts" "$D/sys"
mountpoint -q "$D/dev/pts" || mount -t devpts -o ptmxmode=666 devpts "$D/dev/pts"
mountpoint -q "$D/sys" || mount --bind /sys "$D/sys"
share "$(dirname "$node")"
share "$repo"
share "$app"
share "$RIG"
mkdir -p "$RIG/gnome-shots"
exec chroot "$D" env -i PATH="/usr/sbin:/usr/bin:/sbin:/bin:$(dirname "$node")" HOME=/root LANG=C.UTF-8 \
  SUITE="$suite" SCALE="$scale" SCRIPT="$script" RIG="$RIG" RIMELIGHT_APP="$app" \
  ELECTRON_BIN="${ELECTRON_BIN:-$app/node_modules/electron/dist/electron}" ENGINE="${ENGINE:-html}" SHOW="$SHOW" \
  bash "$here/inside.sh"
