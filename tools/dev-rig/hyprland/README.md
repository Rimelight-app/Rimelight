# Rimelight on a real Hyprland, without a screen (0.8.1)

Hyprland needs a graphics device, so it runs in QEMU, also without KVM. It is
slow there: a run takes 8 minutes, and a drag ends a few pixels short.

1. A disk with `gnome/make.sh tenacious` plus `hyprland grim foot seatd
   iproute2 linux-image-virtual`, copied into an ext4 image `disk.img`, the
   kernel beside it as `vmlinuz`; `vm-init.sh` is `/sbin/init-test` in it and
   `hypr-test.lua` its settings. All in `$HYPR_VM`.
2. `vm-run.sh` starts it. `vm.py` sends commands, mouse and keys.
3. In it: `Hyprland -c /etc/hypr-test.lua`, then the packaged app with
   `RIMELIGHT_E2E=1`, `--no-sandbox --disable-gpu --remote-debugging-port=9333`
   and something that passes port 9334 on to 9333 (QEMU passes 9333 here on to
   9334 there). The rig's server is 10.0.2.2 from inside.
4. `node hyprland/e2e-mini-hypr.mjs`

On 27 December 2026 with Hyprland 0.57 all of this worked: minimize and back,
the rule for the mini player, the keyboard stays where it was, parking,
dragging, the wheel, its own handles at every edge, pin, workspaces, Back,
remembered place, Reset.
