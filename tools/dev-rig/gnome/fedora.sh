#!/bin/bash
# The same as make.sh and run.sh with Fedora's own packages, in a container.
# Usage: fedora.sh make 45
#        fedora.sh install 45 dist/Rimelight-v0.8.1-linux-x86_64.rpm
#        fedora.sh run 45 125 gnome/e2e-mini-gnome.mjs
#        INSTALLED=1 fedora.sh run 45 125 ...      the installed rpm
set -e
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
RIG=${RIG:-/tmp/rimelight-rig}
image=rimelight-fedora:$2
case $1 in
  make)
    docker build -t "$image" - <<X
FROM registry.fedoraproject.org/fedora:$2
RUN dnf install -y --setopt=install_weak_deps=False gnome-shell mutter xorg-x11-server-Xwayland dbus-x11 dbus-daemon \\
  python3-dbus python3-dbusmock foot nodejs nss gtk3 mesa-dri-drivers mesa-libgbm alsa-lib libXScrnSaver at-spi2-core \\
  dejavu-sans-fonts procps-ng which gsettings-desktop-schemas glib2 && gnome-shell --version
X
    ;;
  install)
    # dnf looks for everything the package asks for, as on a real computer.
    tmp=$(mktemp -d)
    cp "$3" "$tmp/rimelight.rpm"
    printf 'FROM %s\nCOPY rimelight.rpm /\nRUN dnf install -y /rimelight.rpm && ls -la /opt/Rimelight/rimelight\n' "$image" > "$tmp/Dockerfile"
    docker build -t "$image-rpm" "$tmp"
    ;;
  run)
    bin="$repo/node_modules/electron/dist/electron"
    [ -z "$INSTALLED" ] || { image=$image-rpm; bin=/opt/Rimelight/rimelight; }
    script=$(realpath "$4")
    mkdir -p "$RIG/gnome-shots"
    docker run --rm --privileged --network host --shm-size 1g \
      -v "$repo:$repo" -v "$RIG:$RIG" \
      -e SUITE="fedora-$2" -e SCALE="$3" -e SCRIPT="$script" -e RIG="$RIG" -e RIMELIGHT_APP="$repo" \
      -e ELECTRON_BIN="$bin" -e ENGINE=html -e SHOW="$SHOW" -e HOME=/root -e LANG=C.UTF-8 \
      "$image" bash "$here/inside.sh"
    ;;
esac
