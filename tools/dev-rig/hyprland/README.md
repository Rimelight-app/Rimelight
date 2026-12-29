# Rimelight on a real Hyprland, without a screen (0.8.1)

Hyprland needs a graphics device, so it runs in QEMU, also without KVM. Then
it is slow: a run takes 8 minutes, and a drag ends a few pixels short.

```
electron-builder --dir --linux            # the packaged app
hyprland/machine.sh make dist/linux-unpacked
hyprland/machine.sh start                 # Hyprland and the app run in it
node hyprland/e2e-mini-hypr.mjs           # with the small rig on this computer
```

`machine.sh` makes a disk with `gnome/make.sh tenacious` plus Hyprland, starts
it with `vm-run.sh` (the screen is 1280x800 at 125 %) and the app in it with
`RIMELIGHT_E2E=1`. `vm.py` sends commands, mouse and keys. The app's port 9333
in there is 9333 here, too; the rig's server is 10.0.2.2 from inside. GitHub
does all this at every push (0.8.2, `hyprland.yml`): with KVM it takes a few
minutes.

On 27 December 2026 with Hyprland 0.57 all of this worked: minimize and back,
the rule for the mini player, the keyboard stays where it was, parking,
dragging, the wheel, its own handles at every edge, pin, workspaces, Back,
remembered place, Reset.
