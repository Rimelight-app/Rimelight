# Fake Android Auto (test app, not shipped)

Connects to Rimelight's media browser service the way Android Auto does (legacy
`MediaBrowserCompat` / `MediaControllerCompat`, Auto's root hints) and runs one scenario, writing
one JSON line per step to `/sdcard/Android/data/<package>/files/autotest.jsonl`. `run_auto.py`
starts a scenario, reads the lines and checks them.

Two builds:

| Flavour | Package | Rimelight debug build lets it… |
|---|---|---|
| `allowed` | `com.tonihk00.clearplay.autotest` | browse and play (AutoAccess.TEST_APP_PACKAGE, debug builds only) |
| `denied` | `com.tonihk00.clearplay.autotest.denied` | only what Media3 gives untrusted apps: the root, no browsing, no search, no transport controls |

## Build

From `android/` (the app's own Gradle wrapper and version catalog; separate build, never part of the app):

```sh
export JAVA_HOME=~/jdk-17 ANDROID_HOME=~/android-sdk
./gradlew -p tools/autotest assembleAllowedDebug assembleDeniedDebug
# → tools/autotest/build/outputs/apk/{allowed,denied}/debug/rimelight-autotest-*-debug.apk
```

Rimelight itself (debug, the test hook and RimelightAuto logs are on): `./gradlew :app:assembleDebug`.

## Run (emulator only)

Always name the emulator: `adb -s emulator-5554 …` and `ANDROID_SERIAL=emulator-5554`.

```sh
adb -s emulator-5554 install -r -g app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 install -r tools/autotest/build/outputs/apk/allowed/debug/rimelight-autotest-allowed-debug.apk
adb -s emulator-5554 install -r tools/autotest/build/outputs/apk/denied/debug/rimelight-autotest-denied-debug.apk
# Rimelight signed in to the rig (big library behind the fault proxy: http://10.0.2.2:4534), then:
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py full       # every tab, album, play, search, voice, covers
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py denied     # the not-allowed app
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py library 5009 2005  # Albums / Artists A–Z: timing, every letter folder crawled, totals
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py coldstart  # Rimelight's process killed first
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py recent | offline | signedout
ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py raw covers uris="content://…"  # read covers as the test app
```

Scenarios by hand: `adb -s emulator-5554 shell am start -n com.tonihk00.clearplay.autotest/.AutoTestActivity --es scenario full --es target com.tonihk00.clearplay.debug`
(extras: `query`, `voice`, `album`, `playlist`, `id`, `uris`).

What it can't show: how the real Android Auto lays the lists out (grid / list, the A·Z button, tabs),
how it handles the error states, and whether Google's assistant routes "play … on Rimelight" here.
That needs the Desktop Head Unit and a phone with Android Auto.
