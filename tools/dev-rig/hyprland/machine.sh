#!/bin/bash
# Hyprland in a virtual machine, from nothing to "the app runs in it" (0.8.2).
# Usage: machine.sh make <folder of the packaged app>   the disk (needs root for some steps)
#        machine.sh start                               the machine, Hyprland and the app
# Then: node hyprland/e2e-mini-hypr.mjs. All in $HYPR_VM. See README.md.
set -e
here=$(cd "$(dirname "$0")" && pwd)
export HYPR_VM=${HYPR_VM:-/var/tmp/rimelight-hyprland}
say() { python3 -c 'import json,sys; print(json.dumps(["h", sys.argv[1]]))' "$1" | python3 "$here/vm.py"; }

case $1 in
make)
  root=$HYPR_VM/root
  sudo mkdir -p "$root"
  sudo chown "$(id -u)" "$HYPR_VM"
  # The same small Ubuntu as for GNOME 51: it has a Hyprland.
  [ -e "$root/tenacious/usr/bin/gnome-shell" ] || sudo env GNOME_ROOT="$root" "$here/../gnome/make.sh" tenacious
  d=$root/tenacious
  sudo chroot "$d" env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq hyprland grim foot seatd iproute2 kmod udev socat linux-image-virtual
  sudo chroot "$d" sh -c 'hyprctl version | head -1' || true
  sudo cp "$here/vm-init.sh" "$d/sbin/init-test"
  sudo chmod +x "$d/sbin/init-test"
  sudo cp "$here/hypr-test.lua" "$d/etc/hypr-test.lua"
  sudo rm -rf "$d/opt/rimelight"
  sudo cp -r "$2" "$d/opt/rimelight"
  sudo cp "$(ls "$d"/boot/vmlinuz-* | tail -1)" "$HYPR_VM/vmlinuz"
  sudo chown "$(id -u)" "$HYPR_VM/vmlinuz"
  sudo umount "$d/proc" "$d/dev" || true
  rm -f "$HYPR_VM/disk.img"
  sudo mke2fs -q -t ext4 -d "$d" "$HYPR_VM/disk.img" 8G
  sudo chown "$(id -u)" "$HYPR_VM/disk.img"
  ;;
start)
  rm -f "$HYPR_VM/console.log"
  setsid nohup bash "$here/vm-run.sh" </dev/null >"$HYPR_VM/qemu.log" 2>&1 &
  for _ in $(seq 1 180); do grep -q READY-SHELL "$HYPR_VM/console.log" 2>/dev/null && break; sleep 1; done
  grep -q READY-SHELL "$HYPR_VM/console.log" || { cat "$HYPR_VM/qemu.log"; tail -40 "$HYPR_VM/console.log"; exit 1; }
  # It says so a moment before it listens: a line sent then would be lost.
  sleep 5
  for _ in 1 2 3; do say 'echo listening' | grep -q listening && break; done
  # Everything runs as root in there; Hyprland wants to be told that this is meant.
  say 'ls -l /dev/dri; (Hyprland --i-am-really-stupid -c /etc/hypr-test.lua >/tmp/hypr.log 2>&1 &)'
  for _ in $(seq 1 60); do say 'hyprctl monitors' | grep -q 1280x800 && break; sleep 2; done
  say 'hyprctl monitors | head -3; tail -5 /tmp/hypr.log'
  say '(socat TCP-LISTEN:9334,fork,reuseaddr TCP:127.0.0.1:9333 >/dev/null 2>&1 &)'
  say '(RIMELIGHT_E2E=1 /opt/rimelight/rimelight --no-sandbox --disable-gpu --remote-debugging-port=9333 >/tmp/app.log 2>&1 &)'
  for _ in $(seq 1 90); do curl -s -m 5 http://127.0.0.1:9333/json | grep -q index.html && { echo "Rimelight runs in it"; exit; }; sleep 2; done
  say 'tail -20 /tmp/app.log; tail -20 /tmp/hypr.log; hyprctl clients'
  exit 1
  ;;
esac
