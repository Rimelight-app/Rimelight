"""Writes the gapless test albums (1.6.5 §3) for a test rig's music folder. Needs ffmpeg and numpy.

    python3 make_albums.py <music folder>      # writes <folder>/Gapless Test/<album>/0N - Part N.<ext>

Albums (artist "Gapless Test", tracks 1-4, the same continuous signal from gapsignal.py):
  Gapless FLAC 16-44   FLAC 16 bit / 44.1 kHz
  Gapless FLAC 24-96   FLAC 24 bit / 96 kHz
  Gapless MP3          MP3 192 kbit/s, LAME (ffmpeg writes the LAME/Xing header: encoder delay and padding)
  Gapless AAC          AAC-LC 192 kbit/s in .m4a (ffmpeg writes an MP4 edit list, no iTunSMPB). Its sample
                       table gives the last frame its real length (e.g. 306), not 1024: Media3 and ffmpeg both
                       play that frame's padding.
  Gapless AAC iTunes   the same encode written the way iTunes / fdkaac files are: every frame 1024 samples in
                       the sample table, plus an iTunSMPB tag (delay 1024, padding, length). Needs mutagen.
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
    "Gapless AAC iTunes": ["aacit"] * 4,
    "Gapless Opus": ["opus"] * 4,
    "Gapless Mixed": ["flac16", "flac16", "flac24", "flac24"],
}
KIND = {  # rate, input format, encoder args, extension
    "flac16": (44100, "s16le", ["-c:a", "flac"], "flac"),
    "flac24": (96000, "s32le", ["-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"], "flac"),
    "mp3": (44100, "f32le", ["-c:a", "libmp3lame", "-b:a", "192k"], "mp3"),
    "aac": (44100, "f32le", ["-c:a", "aac", "-b:a", "192k"], "m4a"),
    "aacit": (44100, "f32le", ["-c:a", "aac", "-b:a", "192k"], "m4a"),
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


def _boxes(b, off, end):
    import struct
    while off < end:
        size, typ = struct.unpack(">I4s", b[off:off + 8])
        yield typ.decode("latin1"), off, size
        if typ in (b"moov", b"trak", b"mdia", b"minf", b"stbl"):
            yield from _boxes(b, off + 8, off + size)
        off += size


def itunes_style(path, samples):
    """Rewrites ffmpeg's .m4a the iTunes way: the last frame 1024 samples in stts (and mdhd), plus iTunSMPB."""
    import struct
    from mutagen.mp4 import MP4, MP4FreeForm
    b = bytearray(open(path, "rb").read())
    frames = None
    for typ, off, size in list(_boxes(b, 0, len(b))):
        if typ == "stts":
            n = struct.unpack(">I", b[off + 12:off + 16])[0]
            entries = [list(struct.unpack(">II", b[off + 16 + 8 * i:off + 24 + 8 * i])) for i in range(n)]
            assert all(d == 1024 for _, d in entries[:-1]), entries
            entries[-1][1] = 1024
            for i, (c, d) in enumerate(entries):
                b[off + 16 + 8 * i:off + 24 + 8 * i] = struct.pack(">II", c, d)
            frames = sum(c for c, _ in entries)
    assert frames
    for typ, off, size in list(_boxes(b, 0, len(b))):
        if typ == "mdhd":
            assert b[off + 8] == 0
            b[off + 28:off + 32] = struct.pack(">I", frames * 1024)
    open(path, "wb").write(b)
    delay, padding = 1024, frames * 1024 - 1024 - samples
    smpb = f" 00000000 {delay:08X} {padding:08X} {samples:016X}" + " 00000000" * 8
    f = MP4(path)
    f["----:com.apple.iTunes:iTunSMPB"] = [MP4FreeForm(smpb.encode())]
    f.save()


def cover(path, colour):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={colour}:s=600x600:d=1",
                    "-vf", "drawbox=x=150:y=150:w=300:h=300:color=white@0.6:t=fill", "-frames:v", "1", path], check=True)


def main(out, only=None):
    for kind in KIND:
        rate = KIND[kind][0]
        for c in sig.bounds(rate)[1:-1]:
            assert all(c % f for f in FRAMES), (kind, c)
    colours = ["0x3b5b92", "0x925b3b", "0x3b925b", "0x7b3b92", "0x92873b", "0x3b8592"]
    for (album, kinds), colour in zip(ALBUMS.items(), colours + ["0x5b3b92"]):
        if only and album not in only:
            continue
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
            if kind == "aacit":
                itunes_style(path, b[i + 1] - b[i])
            print("wrote", path, flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:] or None)  # optional album names: write only those
