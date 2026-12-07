# Gapless harness (1.6.5 §3)

Measures what happens at each song boundary when an album plays from song 1 to the end: was the
audio output reopened, were samples lost or added, was silence inserted, is there a click.

## Files

- `gapsignal.py`: the test signal. A 4-minute stereo slow sine sweep with a quiet click doublet every
  250 ms, so any lost or doubled sample shows. It is cut into 4 songs at positions that are not on any
  codec's frame boundary.
- `make_albums.py <music folder>`: writes the test albums under `Gapless Test/`:
  - FLAC 16/44.1
  - FLAC 24/96
  - MP3 (LAME, gapless header)
  - AAC .m4a (ffmpeg writes an edit list, no iTunSMPB)
  - Opus (Ogg)
  - Mixed (tracks 1–2 FLAC 16/44.1, tracks 3–4 FLAC 24/96)

  Add them to a test server (the dev rig) and rescan.
- `analyse.py <tap dir> <kinds>`: the boundary table from the PCM a debug build saved (PcmTap).
  `analyse.py --selftest` proves it first. It must give:
  - 0 on the untouched signal
  - −441 samples for 10 ms cut out at 44.1 kHz
  - +220 and a click for 5 ms of silence
  - "reopen" for an output reopened at a boundary
  - +100 for 100 samples played twice
  - 0 for ffmpeg's decode of the MP3 album
- `run.py <out dir> <path:album> ...`: one command per path. It sets the debug app's quality and format
  (its settings file, through run-as), turns PcmTap on, and plays the album through the fake-Auto app
  (`tools/autotest`, scenario `gapless`: play by ID, seek near each song's end). Then it pulls the taps
  and prints the table. Results go in `<out dir>/<path>-<album>/result.json` and `<out dir>/summary.json`.

## Run (emulator, a few minutes)

```
cd android
python3 tools/gapless/analyse.py --selftest
ANDROID_SERIAL=emulator-5554 python3 tools/gapless/run.py /tmp/gapless \
    original:flac16 original:flac24 original:mp3 original:aac original:opus original:mixed \
    opus:flac16 mp3:flac16 aac:flac16 dl-original:flac16 dl-opus:flac16 slow:flac24
```

Needs:
- the debug build signed in to the rig (never a real server)
- the fake-Auto app installed
- the fault proxy in front of the rig

`--lead 0` plays every song through instead of seeking 15 s before each end. The `slow` path always
plays through, with the emulator's network held to 2 Mbit/s (`adb emu network speed`, emulator only).

## Reading the table

| column | meaning |
|---|---|
| reopen | a new tap file started between the two songs: the output was closed and opened again (a gap in time, and a 20 ms fade-in) |
| delta | samples lost (−) or added (+) at the boundary, at the rate that was played |
| silence | the longest digital silence within 50 ms of the boundary |
| click | the difference from the reference near the boundary stands out from the codec's usual error |

Pass levels:
- FLAC and Opus originals and downloads: 0 samples, no reopen.
- MP3/AAC with gapless info: ≤ 1 ms.
- Streams converted on the fly are measured and reported.
- A change of rate or bit depth (the Mixed album, 2→3) reopens the output; that is expected.
