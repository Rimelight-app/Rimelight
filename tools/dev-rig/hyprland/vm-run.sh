#!/bin/bash
# The machine: disk.img is `tenacious` of gnome/make.sh plus Hyprland.
cd "${HYPR_VM:-/var/tmp/rimelight-hyprland}"; rm -f cmd.sock qmp.sock
# With KVM where there is one (GitHub), else slowly without.
fast="-accel tcg,thread=multi,tb-size=1024"; [ -w /dev/kvm ] && fast="-accel kvm"
exec qemu-system-x86_64 $fast -cpu max -smp 2 -m 4096 -nodefaults -no-reboot -display none -vga none \
 -kernel vmlinuz -append "console=ttyS0 root=/dev/vda rw init=/sbin/init-test quiet mitigations=off" \
 -drive file=disk.img,format=raw,if=virtio -device virtio-gpu-pci,xres=1280,yres=800 -device virtio-tablet-pci -device virtio-keyboard-pci \
 -netdev user,id=n0,hostfwd=tcp:127.0.0.1:9333-:9334 -device virtio-net-pci,netdev=n0 -serial file:console.log -serial unix:cmd.sock,server=on,wait=off -qmp unix:qmp.sock,server=on,wait=off
