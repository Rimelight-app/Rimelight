# Rimelight for Android

The Rimelight frosted-glass player for Navidrome / OpenSubsonic, as a native Android app
([Rimelight-app/Rimelight](https://github.com/Rimelight-app/Rimelight), branch `android`).
It was called ClearPlay for Android up to 1.6.0 (same app, same application ID; 1.6.1 updates over it).
Kotlin, Jetpack Compose, Media3 (ExoPlayer + MediaLibraryService), Coil, Haze, Ktor.
Same design tokens as the desktop `.glass` theme (`src/themes.css`).

Status: **1.8.1** — see `CHANGELOG.md`.

## The library on the phone

Since 1.8.0 the app keeps a copy of the server's lists (albums, artists, songs, genres, playlists, likes; no music) in
a database per account, `filesDir/library/`. Pages and search read only that copy, so they are the same online and
offline; what doesn't play offline is grey.

- **When it is read:** after signing in, when the app opens (at most every 5 minutes), when the server answers again,
  after "Scan library" and when a car connects. A finished scan or a new server version means a full read, otherwise only
  likes and playlists are looked at. Above 5,000 songs the first read waits for Wi-Fi. Settings → Library → **Reload
  library** reads everything at once.
- **When it is accepted:** only if the counts prove it complete. Until then, and after any failed request, the old copy stays.
- **It is only a copy:** another database version or a damaged file is deleted and read again, there are no migrations.
  What exists nowhere else has its own file: waiting likes and ratings (`edits.json`), listens (`scrobbles.json`), the
  queue (`queue.json`, `position.json`) and downloads.
- The rules are in `SyncRules`; their cases (`app/src/test/resources/library-sync-cases.json`) are shared with the desktop.

## Lyrics

Word by word since 1.8.2, only from times that are there: `getLyricsBySongId` with `enhanced=true` (cue lines), or enhanced
LRC (`<mm:ss.xx>`) in any lyrics text. `data/api/LyricWords` turns both into spans of the line's text; a line whose times
don't fit its text stays a line. `followLyrics` (`ui/player/LyricMotion`) is the one loop that follows the player for lines
and words. A source's `offset` is applied once, when it is read.

- **Saved with downloads:** `filesDir/lyrics/<song id>~<hash of server and id>.json`, shown at once and kept as the server has them.
- **The listener's own:** `filesDir/lyrics-own/`, one file per song: an imported file, which goes before everything else, and a
  correction in time. Only on this phone, not in the settings backup, and gone with the account.

## Playlists

New playlist, add songs, reorder, remove, rename and delete (1.8.0), and the queue saved as a playlist (1.8.1). Changes go to the server at once and need it; they
don't wait like likes do. Before a changed order is saved the app reads the list again: changed on another device, that
list wins. Before songs are added that would be in the list twice, the app asks (1.8.2). Songs whose file is missing on the server can't be kept when a list is saved, so the app asks first. Smart
playlists and those of other users are read-only. A playlist of more than 9,900 songs can be filled, renamed and
deleted, but not reordered (Navidrome's limit for one request).

## Install and update with F-Droid

Releases are also published to an F-Droid repository, signed with the same app key as the APKs on the
GitHub release, so it installs and updates over a GitHub install (and the other way round).

<img src="docs/fdroid-repo-qr.png" alt="QR code to add the Rimelight F-Droid repository" width="200">

**Add it:** in F-Droid (or Droid-ify, Neo Store) go to Settings → Repositories → **+** and scan the QR code
above, or paste this link (it includes the key fingerprint, so F-Droid can check the repository is real):

```
https://rimelight-app.github.io/Rimelight/repo?fingerprint=c8dce8f319249c51f8fd1c7421bf96a90f90d8b073364cb33b4ca9317d26a661
```

Then search for **Rimelight** and install. If your app asks for the address and the fingerprint separately:

- Address: `https://rimelight-app.github.io/Rimelight/repo`
- Fingerprint: `C8DCE8F319249C51F8FD1C7421BF96A90F90D8B073364CB33B4CA9317D26A661`

The repository is rebuilt by the `fdroid-repo` job in `.github/workflows/android.yml` on every `android-v*`
release (`android/tools/fdroid/publish.sh`). The listing text comes from `android/fastlane/metadata/`.

## Android Auto

Rimelight shows up in Android Auto as a media app (1.6.2): Home, Library, Playlists and Downloads in
the car, search, Resume and Shuffle library.

- Needs Google Play services on the phone (Android Auto itself depends on it).
- Rimelight isn't on Google Play, so Android Auto lists it only with **Unknown sources** on: in the
  Android Auto app, open **Version** and tap it 10 times to unlock developer settings, then
  **⋮ → Developer settings → Unknown sources** on. Disconnect and reconnect the car (or restart the
  head unit).
- Downloads (and music on the phone, if Settings allows it) work in the car without a connection.
- Albums A–Z and Artists A–Z list everything. A library too big for one car list (Android Auto
  takes about 400–500 rows) comes in letter folders: A–Z, the Cyrillic letters, # and Other; a
  letter that is still too big is split again (Ta–Th, Ti–Tz).

For developers: the debug build (`./gradlew :app:assembleDebug`) logs what Android Auto asks under
the tag `RimelightAuto`; `tools/autotest/` is a fake Android Auto for emulator tests (its README
has the build and run commands).

## Build

Needs JDK 17 and the Android SDK (platform 37, build-tools 36).

```sh
cd android
echo "sdk.dir=$HOME/android-sdk" > local.properties   # once
./gradlew assembleDebug            # app/build/outputs/apk/debug/
./gradlew testDebugUnitTest        # logic tests + screenshot tests
./gradlew recordRoborazziDebug     # writes screenshots to app/build/screens/
./gradlew --stop                   # free the memory afterwards
./gradlew assembleRelease -PcpReleaseSuffix=.rtest   # release-speed test build next to the real app
```

`gradle.properties` keeps Gradle small (2 GB heap, 2 workers).

## Layout

```
app/src/main/java/com/tonihk00/clearplay/
  ClearPlayApp.kt          app graph (no DI framework), session, Coil setup
  data/api/                OpenSubsonic client (token auth), models, LRC parser, times for words
  data/ServerStore.kt      saved servers (DataStore; token + salt only, never the password)
  data/library/AppLibrary  the library of the signed-in account: read from the phone, online and offline
  data/library/LibrarySync when it is read from the server, and whether a read is accepted (SyncRules)
  data/library/LibraryDb   the stored copy, one file per account; never migrated, only read again
  data/library/EditQueue   likes and ratings: shown at once, kept until the server has them
  data/library/PlaylistEdits  changes to playlists: sent at once, never over another device's
  player/PlaybackService   Media3 MediaLibraryService: notification, lock screen, Bluetooth
  player/PlayerConnection  MediaController wrapper: queue ops, shuffle library
  player/Scrobbler         now playing + submission after half the song or 4 min
  data/ScrobbleQueue       listens waiting for the server (offline plays), kept in a file
  player/SourceRouter      playback source per song: download or server
  player/BitPerfect        USB DAC bit-perfect output (Android 14 mixer attributes) + output path shown in the player
  player/HiResAudioRenderer  float decoding only for songs above 16 bits
  player/PcmTap           debug-only capture of the PCM sent to the output (sample checks)
  player/QueueStore        the queue as last left (filesDir/queue.json, position.json) for playback resumption
  player/SongBook          the queue's songs by id; the queue items themselves carry no JSON
  player/QueueWatcher      service-side listener: saves the queue, feeds Continue, Resume shortcut
  player/QueueFiller       shuffle library's refill, on the service's player
  player/QueueHandoff      Continue on other devices: the rules, ported line by line from desktop 0.6.2
  player/Handoff           Continue on other devices at run time (saves, look, offer, left behind)
  ui/theme/Theme.kt        design tokens (Cp.*), Inter, motion
  ui/shell/                the app around the pages: navigation, tab bar, player, an album's travelling cover
  ui/components/           glass panels, covers, play/pause morph, stars, backdrop, rows that can be dragged
  ui/library|search|player|login|settings/
```

## Design rules (same as the desktop)

- Base `hsl(240 14% 5%)`; surfaces are white at low alpha; 16 dp radius; Inter; Lucide at 1.75.
- The cover is blurred **once** into a 48 px bitmap (`Backdrop.kt`) and stretched; nothing
  large is blurred live. Haze blurs only the mini player.
- Controls animate in ~180 ms, screens in ~300 ms; the system "Remove animations" setting
  turns them off.

## Releases

`.github/workflows/android.yml` runs on changes under `android/`. A tag `android-vX.Y.Z`
publishes `Rimelight-X.Y.Z.apk` as a GitHub release that is **not** marked latest,
so the desktop updater keeps seeing desktop releases.

Every release is signed with the same key, so each APK installs over the previous one
(versionCode is the workflow run number). A tag build fails if the key is missing.
The key lives outside the repo (`~/clearplay-android-signing/` on hp-server; back it up:
losing it means the next APK can't update the installed app). Repository secrets: `ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

## Stages

1. **Base app** (this): login, library (albums, artists, songs, playlists, favourites,
   genres), search, background playback with notification / lock screen / Bluetooth,
   queue (play next, add to end, clear keeping the playing song, shuffle library), likes,
   1–5 ratings, scrobbling, fullscreen player with synced lyrics.
2. Offline downloads, queue hand-off with the desktop, Android Auto (1.6.2), ReplayGain, EQ,
   sleep timer, bitrate cap.
3. AutoDJ, stats, widget, several servers.

## Bit-perfect output

`PlaybackService` uses a `DefaultAudioSink` with float output, and `HiResAudioRenderer` asks the decoder
for float only for songs above 16 bits (24-bit FLAC stays exact: the platform decoder gives
`sample / 2^(bits-1)`). 16-bit songs decode to 16-bit integers: float output for them played as noise
on a Galaxy S24 (1.5.0). The sink output is wrapped by `BitPerfectOutputProvider`. With the setting on
and a USB DAC attached (API 34+), it picks the DAC's `MIXER_BEHAVIOR_BIT_PERFECT` format with the song's
rate and channels (32-bit, then 24-bit packed, then float; 16-bit only for 16-bit songs), sets it with
`AudioManager.setPreferredMixerAttributes` before the AudioTrack opens, and converts the samples
to that format (exact, tested in `BitPerfectTest`). Volume stays at full scale.
**Anything that changes samples (ReplayGain, EQ, crossfade, speed) must be off while it is on**:
list it in `Settings.alteringSamples()`.

Phones without bit-perfect modes (Samsung One UI, many OEM/Lineage builds) still offer normal
(`MIXER_BEHAVIOR_DEFAULT`) mixer attributes for the DAC; then the same call sets the mixer to the song's
rate and depth ("No resampling" in the player). The samples still pass the mixer, so this is not bit-perfect.

Media3 fades in the first 20 ms after a start, seek or output change (against clicks); it can't be
turned off. Everything after that is exact, including gapless song changes at the same rate.

Settings → Playback → Bit-perfect USB output → USB DAC details shows what Android reports for the DAC (also logged under the
`ClearPlayBitPerfect` tag when bit-perfect can't be used).

**Checking the samples** (debug builds): `adb shell run-as com.tonihk00.clearplay.debug mkdir -p files/pcmtap`,
then `touch files/pcmtap/on` the same way and restart the app. `PcmTapProvider` then saves what the player
sends to the audio output in `files/pcmtap/<n>-<encoding>-<rate>.raw` (2 = 16-bit, 4 = float). Compare with
`ffmpeg -i song.flac -f s16le` (or `s32le` for 24-bit).

Check on a phone with a DAC: `adb shell dumpsys media.audio_flinger`. The USB output thread should
show the song's sample rate, and the track should be marked `BitPerfect true`.

## Testing against a server

Never test against a real library: ratings, likes and scrobbles change it. Use the
dev rig on another port, e.g. `PORT=4544 RIG=~/clearplay-rig tools/dev-rig/setup.sh`;
the emulator reaches it at `http://10.0.2.2:4544` (admin / test1234).

### Continue on other devices, end to end

`tools/e2e/` drives the app through its UI (adb + `uiautomator dump`) against the rig's
Navidrome 0.64.2, with `pretend_desktop.mjs` playing Rimelight desktop (c=Rimelight; `--client ClearPlay` or
`DESKTOP_CLIENT=ClearPlay` plays a ClearPlay 0.6.1 desktop not updated yet) using the
desktop's own rules (`git show v0.6.2:src/service/queue-handoff.ts > rules.ts`, Node 22.18+):

```sh
cd android/tools/e2e
ANDROID_SERIAL=emulator-5554 RULES=/path/to/rules.ts python3 handoff_e2e.py        # the 12 cases
ANDROID_SERIAL=emulator-5554 python3 device_checks.py   # Android 17 audio, resumption, shortcuts, Statistics
THROWAWAY=1 RIG=http://127.0.0.1:4546 MUSIC=/path/to/its/music python3 playlists.py   # playlists; moves files of that rig away and back
```

The shared rule cases (`app/src/test/resources/queue-handoff-cases.json`) are a byte-for-byte
copy of the desktop's; change them there first, then copy.

### Benchmarks and the Baseline Profile

```sh
./gradlew :benchmark:connectedBenchmarkReleaseAndroidTest   # startup, Albums fling, player → lyrics
./gradlew :app:generateBaselineProfile                       # before a release: regenerates
                                                             # app/src/main/generated/baselineProfiles/
```

Both sign in to the rig through the login screen if needed (instrumentation arguments
`cpServer`, `cpUser`, `cpPassword`).
