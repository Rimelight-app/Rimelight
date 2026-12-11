# widget-soak

Random actions from every source that can change what plays, and after each one a check that every
placed Rimelight widget shows the player's song and play state. Written for 1.6.6 §1.5; run it again
for any change to the widget path. Full usage and the list of sources: the docstring of `soak.py`.

```
# emulator, a debug build signed in to the big rig through the fault proxy (tools/dev-rig)
python3 soak.py place  --serial emulator-5554 --app com.tonihk00.clearplay.debug --label "Rimelight" --out OUT
python3 soak.py run    --serial emulator-5554 --app com.tonihk00.clearplay.debug --label "Rimelight" --out OUT \
    --actions 1000 --start "search:Widget Test A|Widget Test B" --start-match '^Widget [AB]\d$' \
    --proxy http://127.0.0.1:4534 --continue-ids "$(cat widget-ids.txt)"
python3 soak.py remove --serial emulator-5554 --app com.tonihk00.clearplay.debug --out OUT
```

- `device.py`: adb, uiautomator dumps, the guard (no input unless the expected app or this tool's
  home-screen page is on screen; never a tap on the "Continue" handoff bar outside the Continue
  source), the player's state from `dumpsys media_session`, the widgets read from the launcher.
- `place.py`: the three sizes put on a new, empty page through the launcher's widget picker, and
  taken off again.
- `soak.py`: the actions and the checks. Outputs `actions.jsonl`, `mismatches.jsonl` (each with
  the app's widget trace around it, `RimelightWidgetTrace`) and `summary.json`.

`--phone` applies the owner's-phone rules (no emulator-only source, media volume must be 0, the
guard before every input, no searching through other home-screen pages).
