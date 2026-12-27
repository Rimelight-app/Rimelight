#!/bin/bash
# A small Ubuntu with its own GNOME, in a folder, to test in (0.8.1).
# Usage (as root): make.sh noble|resolute|tenacious
#   noble = 24.04, GNOME 46; resolute = 26.04, GNOME 50; tenacious = 27.04, GNOME 51
set -e
suite=$1
D=${GNOME_ROOT:-/var/tmp/rimelight-gnome}/$suite
mirror=${MIRROR:-http://archive.ubuntu.com/ubuntu/}
[ -e /usr/share/debootstrap/scripts/$suite ] || ln -s gutsy /usr/share/debootstrap/scripts/$suite
debootstrap --variant=minbase --components=main,universe "$suite" "$D" "$mirror"
cp /etc/resolv.conf "$D/etc/resolv.conf"
echo 'APT::Install-Recommends "false"; APT::Sandbox::User "root";' > "$D/etc/apt/apt.conf.d/99small"
# Nothing starts by itself in here.
printf '#!/bin/sh\nexit 101\n' > "$D/usr/sbin/policy-rc.d"
chmod +x "$D/usr/sbin/policy-rc.d"
mount -t proc proc "$D/proc"
mount --bind /dev "$D/dev"
small() { chroot "$D" env DEBIAN_FRONTEND=noninteractive "$@"; }
small apt-get update -qq
small apt-get install -y -qq gnome-shell xwayland dbus-x11 python3-dbusmock foot \
  libnss3 libgtk-3-0t64 libgl1-mesa-dri libgbm1 libasound2t64 fonts-dejavu-core procps
small gnome-shell --version
