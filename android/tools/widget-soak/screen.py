"""widget-soak's screen reader: the widgets read from a screenshot when uiautomator can't.

From 1.6.6 the Large widget's elapsed time is a Chronometer that the launcher ticks every second.
Each tick is an accessibility event, so while a song plays `uiautomator dump` never sees the 1 s
of quiet it waits for ("ERROR: could not get idle state.") and no dump of the home screen comes.

What the screenshot can't tell by itself is learned from the dumps that do work (paused, the
Chronometer stopped), on this tool's widget page only:
- the layout: each widget's frame, its buttons and its title line (bounds from the dump);
- the page: the Previous / Next glyphs of the sizes that have them, at their places (the "this
  tool's page is showing" check: the card behind them is tinted from each cover, so only the glyphs
  are compared: the pixels far from the button area's own background colour, so that glyphs in a
  colour (1.6.6's "Button colour: match the app icon") count as well as white ones);
- the titles: the white text in each size's title line, per song title the dump named.
While playing, a widget is then read as: play state from the round button's glyph (one shape:
Play; two bars: Pause; no learning needed), title = the learned title whose text matches (or
unknown: the check counts it as unverified, never as a match).

Nothing is written to disk: on a phone the screen may show the owner's things.
"""
import subprocess

import numpy as np

WHITE = 170          # white glyphs and text on the tinted card (the card is darkened under them)
SAME_TEXT = 8        # text pixels (beyond 1 px of the other's ink) still read as the same title
SAME_PAGE = 10.0     # % of differing Previous / Next glyph pixels still read as this tool's page
INK = 90             # a page glyph's pixel differs from its button's background by this much (one channel)
GLYPH = 70           # a button glyph differs from its disc by at least this much (1.6.6: dark on white)


def grab(adb, serial):
    """The screen as an (h, w, 3) int16 array (screencap's raw form: no PNG round trip)."""
    b = subprocess.run([adb, "-s", serial, "exec-out", "screencap"], capture_output=True, timeout=30).stdout
    if len(b) < 16:
        return None
    w, h = int.from_bytes(b[0:4], "little"), int.from_bytes(b[4:8], "little")
    if len(b) < 16 + w * h * 4:
        return None
    return np.frombuffer(b[16:16 + w * h * 4], np.uint8).reshape(h, w, 4)[:, :, :3].astype(np.int16)


def crop(img, r):
    return img[max(0, r[1]):r[3], max(0, r[0]):r[2]]


def white(a):
    return a.mean(axis=2) > WHITE


def ink(a):
    """A button's glyph in any colour: the pixels far from the area's median (its background)."""
    if a.size == 0:
        return np.zeros(a.shape[:2], bool)
    bg = np.median(a.reshape(-1, 3), axis=0)
    return np.abs(a - bg).max(axis=2) > INK


def differ(a, b):
    """% of pixels that differ between two masks of the same shape, relative to their ink."""
    if a is None or b is None or a.shape != b.shape:
        return 100.0
    ink = max(1, (int(a.sum()) + int(b.sum())) // 2)
    return 100.0 * float((a != b).sum()) / ink


def dilate(m):
    """[m] grown by one pixel in every direction."""
    out = m.copy()
    out[1:, :] |= m[:-1, :]
    out[:-1, :] |= m[1:, :]
    out[:, 1:] |= m[:, :-1]
    out[:, :-1] |= m[:, 1:]
    out[1:, 1:] |= m[:-1, :-1]
    out[:-1, :-1] |= m[1:, 1:]
    out[1:, :-1] |= m[:-1, 1:]
    out[:-1, 1:] |= m[1:, :-1]
    return out


def text_differ(a, b):
    """Text pixels of one mask farther than 1 px from the other's ink, both ways (anti-aliased edges
    that flip with the card's tint don't count; a stroke that's there in one only does)."""
    if a is None or b is None or a.shape != b.shape:
        return 10 ** 6
    return int((a & ~dilate(b)).sum() + (b & ~dilate(a)).sum())


def button_state(img, r):
    """'Pause', 'Play' or None from the round button in [r] (its bounds from a dump)."""
    c = crop(img, r).mean(axis=2)
    h, w = c.shape
    if h < 8 or w < 8:
        return None
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(yy - (h - 1) / 2, xx - (w - 1) / 2) / (min(h, w) / 2)
    disc = np.median(c[d < 0.8])
    g = (np.abs(c - disc) > GLYPH) & (d < 0.6)
    cols = g.sum(axis=0) >= 2
    if cols.sum() < 3:
        return None
    runs, prev = 0, False
    for v in cols:
        if v and not prev:
            runs += 1
        prev = v
    return "Pause" if runs == 2 else "Play" if runs == 1 else None


class Screen:
    """Per widget size, the layouts seen (variants: the Large size moves its buttons up when it shows
    an "Up next" line), each with its page glyphs and the titles learned in it."""

    def __init__(self):
        self.variants = {}    # kind: [{"host", "buttons": {desc: b}, "title": b, "ref": mask, "titles": [(t, m)]}]
        self.last_diffs = []  # the last page check's glyph differences (%), for the skip messages
        self.last_unknown = []  # the last read's titles not learned yet: (kind, variant, mask)
        self.on_title = None    # called (kind, variant, title, mask) when a title is learned

    # summaries
    @property
    def layout(self):
        return self.variants

    @property
    def refs(self):
        return {k: True for k, vs in self.variants.items() if any(v["ref"] is not None for v in vs)}

    @property
    def titles(self):
        return {k: [t for v in vs for t in v["titles"]] for k, vs in self.variants.items()}

    def separation(self):
        """The smallest difference (text pixels) between two different learned titles in one layout:
        must stay well above SAME_TEXT, or two titles could be read as each other."""
        best, self.closest = None, None
        for kind, vs in self.variants.items():
            for n, v in enumerate(vs):
                ts = v["titles"]
                for i in range(len(ts)):
                    for j in range(i + 1, len(ts)):
                        if ts[i][0] != ts[j][0]:
                            d = text_differ(ts[i][1], ts[j][1])
                            if best is None or d < best:
                                best, self.closest = d, (kind, n, ts[i][0], ts[j][0])
        return best

    def ready(self):
        return bool(self.refs)

    # ------------------------------------------------------------------ learning (from a dump)

    @staticmethod
    def _title_region(w, nodes):
        """The title line: the title's own bounds, widened to where the next thing on its row starts."""
        b = w["bounds"]
        t = next((n for n in nodes if n["text"] == w["title"] and b[0] <= n["center"][0] <= b[2]
                  and b[1] <= n["center"][1] <= b[3]), None)
        if t is None:
            return None
        tb = t["bounds"]
        right = b[2] - 8
        for n in nodes:
            nb = n["bounds"]
            if n is t or not (b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3]):
                continue
            if nb[0] > tb[0] and nb[1] < tb[3] and nb[3] > tb[1] and n["desc"]:
                right = min(right, nb[0] - 2)
        return [tb[0], tb[1], right, tb[3]]

    @staticmethod
    def _ref(img, buttons):
        return np.concatenate([ink(crop(img, buttons["Previous"])), ink(crop(img, buttons["Next"]))], axis=1)

    def learn(self, ws, nodes, before, grab_after):
        """From a dump on this tool's page ([ws] its widgets) and the screenshot taken just before it:
        each size's layout variant, its page glyphs and the title shown. What is learned from pixels
        is taken only where a screenshot after the dump ([grab_after], called at most once) agrees."""
        after = None

        def get_after():
            nonlocal after
            if after is None:
                after = grab_after()
            return after

        for kind, w in ws.items():
            b = w["bounds"]
            buttons = {}
            for n in nodes:
                if n["desc"] in ("Previous", "Next", "Play", "Pause", "Like", "Unlike", "Liked", "Shuffle") and \
                        b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3]:
                    buttons["Toggle" if n["desc"] in ("Play", "Pause") else n["desc"]] = n["bounds"]
            if "Toggle" not in buttons:
                continue
            vs = self.variants.setdefault(kind, [])
            v = next((x for x in vs if x["buttons"].get("Toggle") == buttons["Toggle"]), None)
            if v is None:
                v = {"host": b, "buttons": buttons, "title": None, "ref": None, "titles": []}
                vs.append(v)
            v["buttons"].update(buttons)
            region = self._title_region(w, nodes) if w["title"] else None
            if region:
                old = v["title"]
                if old and region != old:
                    region = [min(old[0], region[0]), min(old[1], region[1]), max(old[2], region[2]), max(old[3], region[3])]
                if region != old:
                    v["title"] = region
                    v["titles"] = []  # learned again in the wider line
            # The page glyphs.
            if "Previous" in v["buttons"] and "Next" in v["buttons"]:
                r = self._ref(before, v["buttons"])
                if r.sum() and (v["ref"] is None or differ(v["ref"], r) > SAME_PAGE):
                    a = get_after()
                    if a is not None:
                        r2 = self._ref(a, v["buttons"])
                        if differ(r, r2) <= 2.0:
                            v["ref"] = r2
            # The title.
            if w["title"] and v["title"] and not any(t == w["title"] for t, _ in v["titles"]):
                a = get_after()
                if a is None:
                    continue
                m0, m1 = white(crop(before, v["title"])), white(crop(a, v["title"]))
                if text_differ(m0, m1) <= 2 and m1.sum():
                    v["titles"].append((w["title"], m1))
                    if self.on_title:
                        self.on_title(kind, v, w["title"], m1)

    # ------------------------------------------------------------------ reading

    def _pick(self, kind, img):
        """The variant of [kind] showing in [img] (by its page glyphs), None if none matches, or
        "free" when the size has no glyphs to tell (then the first variant whose title reads)."""
        vs = self.variants.get(kind, [])
        with_ref = [v for v in vs if v["ref"] is not None]
        if not with_ref:
            for v in vs:
                if v["title"] and self._title(v, img):
                    return v, None
            return (vs[0] if vs else None), None
        best = min(((differ(v["ref"], self._ref(img, v["buttons"])), i) for i, v in enumerate(with_ref)))
        return (with_ref[best[1]] if best[0] <= SAME_PAGE else None), best[0]

    @staticmethod
    def _title(v, img):
        if not v["title"]:
            return None
        m = white(crop(img, v["title"]))
        best = min(((text_differ(mask, m), t) for t, mask in v["titles"]), default=(10 ** 6, None))
        return best[1] if best[0] <= SAME_TEXT else None

    def on_page(self, img):
        picks = {k: self._pick(k, img) for k in self.variants}
        self.last_diffs = [round(d, 1) for _, d in picks.values() if d is not None]
        return bool(self.last_diffs) and all(v is not None for k, (v, d) in picks.items() if k in self.refs)

    def nodes(self, img, launcher, app):
        """Dump-like nodes of this tool's page read from [img] ([] when the page isn't showing).
        A title that isn't learned yet is given as the text "?" (unverified)."""
        self.last_unknown = []
        if img is None or not self.on_page(img):
            return []
        out = []

        def node(text, desc, pkg, cls, b):
            out.append({"text": text, "desc": desc, "pkg": pkg, "cls": cls, "bounds": list(b),
                        "center": ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2), "clickable": False,
                        "checked": False, "checkable": False, "screen": True})

        for kind in self.variants:
            v, _ = self._pick(kind, img)
            if v is None:
                continue
            node("", "Rimelight", launcher, "android.appwidget.AppWidgetHostView", v["host"])
            for desc, b in v["buttons"].items():
                if desc == "Toggle":
                    st = button_state(img, b)
                    if st:
                        node("", st, app, "android.widget.FrameLayout", b)
                else:
                    node("", desc, app, "android.widget.FrameLayout", b)
            if v["title"]:
                t = self._title(v, img)
                if t is None:
                    self.last_unknown.append((kind, v, white(crop(img, v["title"]))))
                node(t or "?", "", app, "android.widget.TextView", v["title"])
        return out
