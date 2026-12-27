#!/bin/bash
# gnome.sh <suite> <scale> <script run inside the session> : a real GNOME Shell without a screen
s=$1; D=/home/claude/sys/$s; export SCALE=$2 INNER=$3 SUITE=$s
mountpoint -q $D/home/claude/rl || { mkdir -p $D/home/claude/{rl,bin,out}; for d in rl bin out; do mount --bind /home/claude/$d $D/home/claude/$d; done; }
mountpoint -q $D/dev/shm || mount -t tmpfs tmpfs $D/dev/shm; mountpoint -q $D/dev/pts || { mkdir -p $D/dev/pts; mount -t devpts -o ptmxmode=666 devpts $D/dev/pts; }; mkdir -p $D/sys; mountpoint -q $D/sys || mount --bind /sys $D/sys
exec chroot $D env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LANG=C.UTF-8 SCALE=$SCALE INNER=$INNER SUITE=$SUITE APP_ARGS="$APP_ARGS" MINI_TEST_AUTO=${MINI_TEST_AUTO:-1500} bash /home/claude/bin/gnome-in.sh
