"""Writes the gapless test albums (1.6.5 §3) for a test rig's music folder. Needs ffmpeg and numpy.

    python3 make_albums.py <music folder>      # writes <folder>/Gapless Test/<album>/0N - Part N.<ext>

Albums (artist "Gapless Test", tracks 1-4, the same continuous signal from gapsignal.py):
  Gapless FLAC 16-44   FLAC 16 bit / 44.1 kHz
  Gapless FLAC 24-96   FLAC 24 bit / 96 kHz
  Gapless MP3          MP3 192 kbit/s, LAME (ffmpeg writes the LAME/Xing header: encoder delay and padding)
  Gapless AAC          AAC-LC 192 kbit/s in .m4a (ffmpeg writes an MP4 edit list, no iTunSMPB)
  Gapless Opus         Opus 160 kbit/s in Ogg, 48 kHz (pre-skip and end granule)
  Gapless Mixed        tracks 1-2 FLAC 16/44.1, tracks 3-4 FLAC 24/96
"""
import os, subprocess, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gapsignal as sig  # noqa: E402

ARTIST = "Gapless Test"
ALBUMS = {
    "Gapless FLAC 16-44": ["flac16"] * 4,
    "Gapless FLAC 24-96": ["flac24"] * 4,
    "Gapless MP3": ["mp3"] * 4,
    "Gapless AAC": ["aac"] * 4,
    "Gapless Opus": ["opus"] * 4,
    "Gapless Mixed": ["flac16", "flac16", "flac24", "flac24"],
}
KIND = {  # rate, input format, encoder args, extension
    "flac16": (44100, "s16le", ["-c:a", "flac"], "flac"),
    "flac24": (96000, "s32le", ["-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"], "flac"),
    "mp3": (44100, "f32le", ["-c:a", "libmp3lame", "-b:a", "192k"], "mp3"),
    "aac": (44100, "f32le", ["-c:a", "aac", "-b:a", "192k"], "m4a"),
    "opus": (48000, "f32le", ["-c:a", "libopus", "-b:a", "160k"], "opus"),
}
FRAMES = [64, 576, 960, 1024, 1152, 4096, 4608]


def pcm(kind, a, b):
    rate, fmt, _, _ = KIND[kind]
    x = sig.render(rate, a, b)
    if fmt == "s16le":
        return sig.quantize(x, 16).astype("<i2").tobytes()
    if fmt == "s32le":
        return (sig.quantize(x, 24).astype(np.int64) << 8).astype("<i4").tobytes()
    return x.astype("<f4").tobytes()


def cover(path, colour):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={colour}:s=600x600:d=1",
                    "-vf", "drawbox=x=150:y=150:w=300:h=300:color=white@0.6:t=fill", "-frames:v", "1", path], check=True)


def main(out):
    for kind in KIND:
        rate = KIND[kind][0]
        for c in sig.bounds(rate)[1:-1]:
            assert all(c % f for f in FRAMES), (kind, c)
    colours = ["0x3b5b92", "0x925b3b", "0x3b925b", "0x7b3b92", "0x92873b", "0x3b8592"]
    for (album, kinds), colour in zip(ALBUMS.items(), colours):
        d = os.path.join(out, ARTIST, album)
        os.makedirs(d, exist_ok=True)
        cover(os.path.join(d, "cover.jpg"), colour)
        for i, kind in enumerate(kinds):
            rate, fmt, enc, ext = KIND[kind]
            b = sig.bounds(rate)
            path = os.path.join(d, f"0{i + 1} - Part {i + 1}.{ext}")
            meta = ["-metadata", f"title=Part {i + 1}", "-metadata", f"artist={ARTIST}", "-metadata", f"album_artist={ARTIST}",
                    "-metadata", f"album={album}", "-metadata", f"track={i + 1}/4", "-metadata", "date=2026"]
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", fmt, "-ar", str(rate), "-ac", "2", "-i", "-", *enc, *meta, path],
                           input=pcm(kind, b[i], b[i + 1]), check=True)
            print("wrote", path, flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
