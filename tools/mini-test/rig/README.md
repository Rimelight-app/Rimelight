# Test systems of step A (27 December 2026)

Real desktops without a screen, driven from outside. Paths are those of the
session that wrote them (`/home/claude/...`); adjust them.

- `mksys.sh <noble|resolute|tenacious>`: GNOME 46, 50, 51 in a folder.
  `gnome.sh <suite> <scale> mini-gnome.sh` runs the whole check in it.
- Hyprland 0.57 needs a graphics device, so it runs in QEMU without KVM:
  `tenacious` plus the packages `hyprland grim foot linux-image-virtual seatd
  iproute2`, copied into an ext4 image; `vm-init.sh` is its `init`,
  `vm-run.sh` starts it, `vm.py` sends commands and mouse input.
  `mini-hypr.py`, then `mini-hypr2.py`. A run takes about 5 minutes.
