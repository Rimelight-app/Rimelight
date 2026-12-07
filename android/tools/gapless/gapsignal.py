"""The gapless test signal (1.6.5 §3), shared by make_albums.py and analyse.py.

One continuous 4-minute stereo signal that shows lost or doubled samples: a slow logarithmic sine
sweep (220 → 1760 Hz, the right channel a quarter period behind the left) plus a quiet click (a
+/- doublet) every 250 ms. It is cut into 4 songs at positions that are not on any codec's frame
boundary (MP3 1152/576, AAC 1024, Opus 960/120 at 48 kHz, FLAC 4096/4608).
"""
import numpy as np

TOTAL_S = 240.0
# Song boundaries (seconds). round(t * rate) is not a multiple of 64 at 44.1, 48 or 96 kHz (checked in make_albums).
CUTS_S = [60.00731, 121.00731, 180.50731]
F0, F1 = 220.0, 1760.0
SWEEP_AMP = 0.2
CLICK_AMP = 0.3
CLICK_EVERY_S = 0.25
CLICK_OFFSET_S = 0.0371


def bounds(rate):
    """Sample positions [0, cut1, cut2, cut3, end] at [rate]."""
    return [0] + [int(round(t * rate)) for t in CUTS_S] + [int(round(TOTAL_S * rate))]


def render(rate, start=0, end=None):
    """Float64 samples [start, end) of the continuous signal at [rate], shape (n, 2)."""
    total = int(round(TOTAL_S * rate))
    end = total if end is None else min(end, total)
    n = np.arange(start, end, dtype=np.float64)
    t = n / rate
    k = np.log(F1 / F0) / TOTAL_S
    phase = 2 * np.pi * F0 * (np.exp(k * t) - 1) / k
    left = SWEEP_AMP * np.sin(phase)
    right = SWEEP_AMP * np.sin(phase - np.pi / 2)
    out = np.stack([left, right], axis=1)
    # Clicks: a +/- doublet at each 250 ms mark (sample-exact at every rate).
    first = int(np.ceil((t[0] - CLICK_OFFSET_S) / CLICK_EVERY_S)) if len(t) else 0
    m = max(first, 0)
    while True:
        c = int(round((CLICK_OFFSET_S + m * CLICK_EVERY_S) * rate))
        if c >= end:
            break
        for d, v in ((0, CLICK_AMP), (1, -CLICK_AMP)):
            i = c + d - start
            if 0 <= i < len(out):
                out[i, :] += v
        m += 1
    return out


def quantize(x, bits):
    """Integer samples as a lossless file stores them (no dither)."""
    full = float(2 ** (bits - 1) - 1)
    return np.clip(np.round(x * full), -full - 1, full).astype(np.int32)
