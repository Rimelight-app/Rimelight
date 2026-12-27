#!/bin/bash
export PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LANG=C.UTF-8 XDG_RUNTIME_DIR=/run/u
mount -t proc proc /proc; mount -t sysfs sys /sys; mount -t tmpfs tmpfs /run; mount -t tmpfs tmpfs /tmp; mkdir -p /dev/pts /dev/shm; mount -t devpts devpts /dev/pts; mount -t tmpfs tmpfs /dev/shm
mount -o remount,rw /; mkdir -p -m 700 /run/u /run/dbus; hostname vm; ip link set lo up 2>/dev/null
/usr/lib/systemd/systemd-udevd --daemon; modprobe virtio-gpu; modprobe virtio_input; udevadm trigger --action=add; udevadm settle -t 60
dbus-daemon --system --fork; modprobe virtio_net 2>/dev/null; N=$(ls /sys/class/net | grep -v lo | head -1); ip link set $N up; ip addr add 10.0.2.15/24 dev $N; ip route add default via 10.0.2.2; ls /dev/dri /sys/class/net
(SEATD_VTBOUND=0 seatd >/tmp/seatd.log 2>&1 &) ; sleep 1
export LIBSEAT_BACKEND=seatd XDG_CURRENT_DESKTOP=Hyprland XDG_SESSION_TYPE=wayland WLR_RENDERER_ALLOW_SOFTWARE=1 LIBGL_ALWAYS_SOFTWARE=1
echo READY-SHELL
# commands come in on the second line, one per line; the answer ends with a mark
stty -F /dev/ttyS1 raw -echo 115200
while IFS= read -r line <&3; do bash -c "$line" > /tmp/answer 2>&1; { cat /tmp/answer; printf '\n<<done %s>>\n' $?; } >&3; done 3<>/dev/ttyS1
