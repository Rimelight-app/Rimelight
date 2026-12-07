"""Gapless analyser (1.6.5 §3): reads the PCM a debug build's PcmTap saved while one of the test
albums (make_albums.py) played from song 1 to the end, and reports per song boundary:

  reopen   the output was opened again between the two songs (a new tap file = a gap in time)
  delta    samples lost (negative) or added (positive) at the boundary, from where the signal
           before and after it sits in the tapped PCM (the signal's clicks make it unambiguous)
  silence  the longest run of digital silence within 50 ms of the boundary (ms)
  click    the biggest difference from the reference within 10 ms of the boundary, against the
           usual difference elsewhere (lossy codecs never match exactly); "yes" when it stands out

Usage:
  python3 analyse.py <tap dir> <album kinds>     e.g.  analyse.py taps/ flac16,flac16,flac16,flac16
  python3 analyse.py --selftest                  proves the analyser on made-up taps (0, -441, ...)
Kinds per track: flac16 (44.1 kHz), flac24 (96 kHz), mp3 / aac (44.1 kHz), opus (48 kHz); the rate
of each tap file comes from its name (<n>-<encoding>-<rate>.raw), so converted streams (Opus at
48 kHz from a 44.1 kHz FLAC) are compared with the signal rendered at the rate actually played.
Encodings (Media3 C.ENCODING_*): 2 = 16-bit, 4 = float, 21 = 24-bit, 22 = 32-bit; 2 channels.
Prints a table, and with --json the same as JSON.
"""
import json, os, re, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gapsignal as sig  # noqa: E402

RATE_OF = {"flac16": 44100, "flac24": 96000, "mp3": 44100, "aac": 44100, "opus": 48000}
LOSSLESS = {"flac16", "flac24"}


def load_taps(folder):
    """[(name, rate, samples float64 (n, 2))] in the order the outputs were opened."""
    out = []
    for f in sorted(os.listdir(folder)):
        m = re.match(r"(\d+)-(\d+)-(\d+)\.raw$", f)
        if not m:
            continue
        enc, rate = int(m.group(2)), int(m.group(3))
        raw = open(os.path.join(folder, f), "rb").read()
        if enc == 2:
            x = np.frombuffer(raw[: len(raw) // 4 * 4], "<i2").astype(np.float64) / 32768.0
        elif enc == 4:
            x = np.frombuffer(raw[: len(raw) // 8 * 8], "<f4").astype(np.float64)
        elif enc == 21:
            b = np.frombuffer(raw[: len(raw) // 6 * 6], np.uint8).reshape(-1, 3).astype(np.int32)
            v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
            x = np.where(v >= 1 << 23, v - (1 << 24), v).astype(np.float64) / 8388608.0
        elif enc == 22:
            x = np.frombuffer(raw[: len(raw) // 8 * 8], "<i4").astype(np.float64) / 2147483648.0
        else:
            raise SystemExit(f"{f}: encoding {enc} not handled")
        out.append((f, rate, x.reshape(-1, 2)))
    return out


def find(taps, rate, ref):
    """Where [ref] (n, 2) sits in the taps of [rate]: (tap index, offset, score) or None."""
    best = None
    r = ref[:, 0] - ref[:, 0].mean()
    rn = np.sqrt((r * r).sum())
    for i, (_, rt, x) in enumerate(taps):
        if rt != rate or len(x) < len(r):
            continue
        s = x[:, 0]
        n = 1 << int(np.ceil(np.log2(len(s) + len(r))))
        c = np.fft.irfft(np.fft.rfft(s, n) * np.conj(np.fft.rfft(r, n)), n)[: len(s) - len(r) + 1]
        # Normalised by the energy of each window of the tap.
        e = np.concatenate([[0.0], np.cumsum(s * s)])
        w = np.sqrt(np.maximum(e[len(r):] - e[: len(s) - len(r) + 1], 1e-12))
        score = c / (w * rn)
        k = int(np.argmax(score))
        if best is None or score[k] > best[2]:
            best = (i, k, float(score[k]))
    return best if best and best[2] > 0.5 else None


def boundary(taps, kinds, b):
    """Boundary b (1..3) between track b and b + 1."""
    ra, rb = RATE_OF[kinds[b - 1]], RATE_OF[kinds[b]]
    # The rate each side was actually played at (a converted stream may differ): the taps' rates.
    rates = sorted({t[1] for t in taps})
    res = {"boundary": f"{b}->{b + 1}"}
    pos = {}
    for side, rate0, lo, hi in (("before", ra, -0.75, -0.25), ("after", rb, 0.25, 0.75)):
        hit = None
        for rate in [rate0] + [r for r in rates if r != rate0]:
            B = sig.bounds(rate)[b]
            a, z = B + int(lo * rate), B + int(hi * rate)
            f = find(taps, rate, sig.render(rate, a, z))
            if f:
                hit = (rate, B, a, f)
                break
        if not hit:
            res["error"] = f"signal {side} the boundary not found in the taps"
            return res
        rate, B, a, (ti, off, score) = hit
        # Where the boundary falls in that tap, judged from this side.
        pos[side] = (ti, off + (B - a), rate, score)
    (t1, p1, r1, _), (t2, p2, r2, _) = pos["before"], pos["after"]
    res["rate"] = f"{r1}" if r1 == r2 else f"{r1}->{r2}"
    res["reopen"] = t1 != t2
    if t1 == t2:
        delta = p2 - p1
    else:
        # Different outputs: what the first one played past the boundary plus what the second one
        # played before it (0 + 0 = no samples lost or added; the reopen itself is a gap in time).
        delta = (len(taps[t1][2]) - p1) + p2
        res["files"] = [taps[t1][0], taps[t2][0]]
    res["delta_samples"] = int(delta)
    res["delta_ms"] = round(delta * 1000.0 / r2, 3)
    # Silence around the boundary (in the second side's tap).
    x = taps[t2][2]
    lo, hi = max(0, p2 - int(0.05 * r2)), min(len(x), p2 + int(0.05 * r2))
    quiet = np.all(np.abs(x[lo:hi]) < 1e-4, axis=1)
    run = best = 0
    for q in quiet:
        run = run + 1 if q else 0
        best = max(best, run)
    res["silence_ms"] = round(best * 1000.0 / r2, 2) if best > 2 else 0.0
    # Difference from the reference around the boundary vs the body of the song after it.
    def resid(ti, p, rate, B, lo_s, hi_s):
        x = taps[ti][2]
        a, z = max(0, p + int(lo_s * rate)), min(len(x), p + int(hi_s * rate))
        ref = sig.render(rate, B + (a - p), B + (z - p))
        n = min(len(ref), z - a)
        return np.abs(x[a:a + n] - ref[:n]).max(axis=1) if n > 0 else np.zeros(1)
    B2 = sig.bounds(r2)[b]
    # The window before the boundary runs to where the next song starts, so inserted silence counts.
    gap_s = max(0, p2 - p1) / r1 if t1 == t2 else 0.0
    near = np.concatenate([resid(t1, p1, r1, sig.bounds(r1)[b], -0.01, gap_s), resid(t2, p2, r2, B2, 0.0, 0.01)])
    body = resid(t2, p2, r2, B2, 0.3, 0.7)
    lvl = float(np.percentile(body, 99.9)) if len(body) else 0.0
    peak = float(near.max()) if len(near) else 0.0
    res["click_peak"] = round(peak, 5)
    res["body_level"] = round(lvl, 5)
    res["click"] = bool(peak > max(4 * lvl, 0.02))
    return res


def analyse(taps, kinds):
    return [boundary(taps, kinds, b) for b in (1, 2, 3)]


def table(rows, title):
    out = [title, f"{'boundary':9} {'rate':>12} {'reopen':>6} {'delta':>8} {'ms':>8} {'silence':>8} {'click':>6}"]
    for r in rows:
        if "error" in r:
            out.append(f"{r['boundary']:9} ERROR {r['error']}")
            continue
        out.append(f"{r['boundary']:9} {r['rate']:>12} {('yes' if r['reopen'] else 'no'):>6} {r['delta_samples']:>8} {r['delta_ms']:>8} "
                   f"{r['silence_ms']:>8} {('yes' if r['click'] else 'no'):>6}")
    return "\n".join(out)


# ---------------------------------------------------------------------------------- self-test

def selftest():
    """Made-up taps from the reference: untouched → 0; 10 ms cut → -441; 5 ms of silence → +220;
    an output reopened at a boundary → reopen yes, 0 samples; then a real lossy path (ffmpeg's MP3
    decode, which honours the LAME header) must also come out at 0 or close."""
    import tempfile, subprocess
    rate = 44100
    full = sig.quantize(sig.render(rate), 16).astype(np.int16)
    B = sig.bounds(rate)
    kinds = ["flac16"] * 4
    ok = True

    def write(d, parts, enc=2):
        for i, p in enumerate(parts):
            p.astype("<i2").tofile(os.path.join(d, f"{i:02d}-{enc}-{rate}.raw"))

    def check(name, parts, want):
        nonlocal ok
        with tempfile.TemporaryDirectory() as d:
            write(d, parts)
            rows = analyse(load_taps(d), kinds)
        got = [(r.get("delta_samples"), r.get("reopen"), r.get("silence_ms"), r.get("click")) for r in rows]
        good = all(w is None or g[:len(w)] == w for g, w in zip(got, want))
        ok &= good
        print(("PASS " if good else "FAIL ") + name + f": {got}")

    check("untouched", [full], [(0, False, 0.0, False)] * 3)
    cut = np.concatenate([full[: B[2]], full[B[2] + 441:]])
    check("10 ms cut at boundary 2", [cut], [(0, False, 0.0, False), (-441, False, 0.0), (0, False, 0.0, False)])
    sil = np.concatenate([full[: B[1]], np.zeros((220, 2), np.int16), full[B[1]:]])
    check("5 ms of silence at boundary 1", [sil], [(220, False, 4.99, True), (0, False, 0.0, False), (0, False, 0.0, False)])
    check("output reopened at boundary 3", [full[: B[3]], full[B[3]:]], [(0, False), (0, False), (0, True)])
    dup = np.concatenate([full[: B[1]], full[B[1] - 100: B[1]], full[B[1]:]])
    check("100 samples played twice at boundary 1", [dup], [(100, False), (0, False), (0, False)])
    # A lossy path: ffmpeg decodes the MP3 album (LAME gapless info honoured).
    here = os.path.dirname(os.path.abspath(__file__))
    with tempfile.TemporaryDirectory() as d:
        subprocess.run([sys.executable, os.path.join(here, "make_albums.py"), d], check=True, capture_output=True)
        album = os.path.join(d, "Gapless Test", "Gapless MP3")
        pcm = b"".join(subprocess.run(["ffmpeg", "-v", "error", "-i", os.path.join(album, f), "-f", "s16le", "-ac", "2", "-ar", "44100", "-"],
                                      check=True, capture_output=True).stdout for f in sorted(os.listdir(album)) if f.endswith(".mp3"))
        x = np.frombuffer(pcm, "<i2").reshape(-1, 2)
        t = os.path.join(d, "taps"); os.makedirs(t)
        x.astype("<i2").tofile(os.path.join(t, "00-2-44100.raw"))
        rows = analyse(load_taps(t), ["mp3"] * 4)
        good = all(abs(r.get("delta_samples", 99)) <= 1 and not r.get("reopen") for r in rows)
        ok &= good
        print(("PASS " if good else "FAIL ") + "ffmpeg's MP3 decode (gapless header): " + str([(r.get("delta_samples"), r.get("click")) for r in rows]))
    print("SELFTEST " + ("OK" if ok else "FAILED"))
    return ok


if __name__ == "__main__":
    if sys.argv[1:2] == ["--selftest"]:
        sys.exit(0 if selftest() else 1)
    folder, kinds = sys.argv[1], sys.argv[2].split(",")
    rows = analyse(load_taps(folder), kinds)
    print(table(rows, f"{folder} ({','.join(kinds)})"))
    if "--json" in sys.argv:
        print(json.dumps(rows))
