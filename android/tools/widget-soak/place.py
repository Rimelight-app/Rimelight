"""Places the test app's three widget sizes on a NEW, EMPTY home-screen page (and removes them again),
through the launcher's own widget picker, the way a person does it: long-press an empty spot →
Widgets → the test app's entry → drag a size to the right edge until the launcher adds an empty
page → drop. Every step is guarded (device.Dev.expect); a drop that lands anywhere but an empty page
is undone at once.

Tested with Launcher3-based launchers (the emulator's Pixel launcher, LineageOS Trebuchet).
"""
import time

from device import Guard

SIZES = {"Small": "2 × 2", "Wide": "4 × 1", "Large": "4 × 2"}
# Where each size is dropped on the new page (1080x2400 coordinates, scaled).
TARGETS = {"Large": (540, 520), "Wide": (540, 1080), "Small": (300, 1500)}


def _sc(d, x, y):
    w, h = d.screen_size()
    return int(x * w / 1080), int(y * h / 2400)


def _page_nodes(d, nodes):
    """Nodes in the page area of the launcher (not the hotseat, the search bar or the status bar)."""
    w, h = d.screen_size()
    return [n for n in nodes if n["pkg"] == d.home_package() and (n["text"] or n["desc"])
            and 0.05 * h < n["center"][1] < 0.76 * h and n["desc"] not in ("Home", "Widgets", "Cancel", "Remove")
            and "Workspace" not in n["cls"]]


def empty_spot(d, nodes, avoid=()):
    """A point on the page with nothing under it, or None."""
    w, h = d.screen_size()
    taken = [n["bounds"] for n in _page_nodes(d, nodes)] + list(avoid)
    for y in range(int(0.70 * h), int(0.20 * h), -int(0.04 * h)):
        for x in (int(0.5 * w), int(0.25 * w), int(0.75 * w)):
            if not any(b[0] - 40 <= x <= b[2] + 40 and b[1] - 40 <= y <= b[3] + 40 for b in taken):
                return x, y
    return None


def open_picker(d, label):
    """Long-press an empty spot → Widgets → Browse → [label]'s entry, expanded. Returns nothing."""
    d.expect("picker")
    nodes = d.dump()
    spot = empty_spot(d, nodes)
    if spot is None:
        raise Guard("no empty spot to long-press on this page")
    d.expect("picker")
    d.sh(f"input swipe {spot[0]} {spot[1]} {spot[0]} {spot[1]} 1200")
    time.sleep(1.5)
    nodes = d.dump()
    w = d.find(nodes, "Widgets")
    if not w:
        d.sh("input keyevent KEYCODE_BACK")
        raise Guard("no Widgets item after the long-press")
    d.tap("picker", *w["center"], nodes=nodes)
    time.sleep(2)
    nodes = d.dump()
    b = d.find(nodes, "Browse")
    if b:
        d.tap("picker", *b["center"])
        time.sleep(1.5)
    for _ in range(25):
        nodes = d.dump()
        hdr = d.find(nodes, label)
        if hdr and hdr["center"][1] < d.screen_size()[1] * 0.8:
            break
        d.swipe("picker", *_sc(d, 540, 1700), *_sc(d, 540, 1100), 300)
        time.sleep(0.8)
    else:
        raise Guard(f"'{label}' not in the widget picker")
    # The row's chevron at its right end expands it.
    d.tap("picker", int(d.screen_size()[0] * 0.907), hdr["bounds"][3], nodes=nodes)
    time.sleep(2)
    # Bring the header to the top so its previews follow below it.
    nodes = d.dump()
    hdr = d.find(nodes, label)
    if hdr and hdr["center"][1] > d.screen_size()[1] * 0.3:
        d.swipe("picker", *_sc(d, 540, 1500), 540, 1500 - (hdr["center"][1] - int(d.screen_size()[1] * 0.25)), 600)
        time.sleep(1.5)


def find_preview(d, label, size_text):
    """The preview of [size_text] in [label]'s expanded entry: scrolls down from the header, never
    past another app's entry."""
    seen_header = False
    for _ in range(8):
        nodes = d.dump()
        hdr = d.find(nodes, label)
        if hdr:
            seen_header = True
        if not seen_header:
            raise Guard(f"lost '{label}' in the picker")
        hy = hdr["center"][1] if hdr else -1
        # Other apps' entries: a title with a "N widgets…" line under it.
        others = [n for n in nodes if n["text"] and n["text"] != label and any(
            m["text"].endswith(("widget", "widgets")) or "widgets," in m["text"] or m["text"].endswith(("shortcut", "shortcuts"))
            for m in nodes if 0 < m["bounds"][1] - n["bounds"][3] < 10 and abs(m["bounds"][0] - n["bounds"][0]) < 5)]
        stop = min([n["center"][1] for n in others if n["center"][1] > hy] or [10 ** 6])
        for n in nodes:
            if n["text"] == size_text and hy < n["center"][1] < stop:
                return n
        if stop < 10 ** 6:
            raise Guard(f"{size_text} not under '{label}'")
        d.swipe("picker", *_sc(d, 540, 1700), *_sc(d, 540, 1200), 400)
        time.sleep(1)
    raise Guard(f"{size_text} not found")


def drag(d, x0, y0, path, hold_edge=False, check_empty=None):
    """A long-press drag through motion events: DOWN, wait, MOVE along [path], UP at its end.
    [hold_edge]: hold at the right edge until [check_empty]() says the page under the finger is
    empty (the launcher adds an empty page after the last one). Returns True when dropped."""
    d.sh(f"input motionevent DOWN {x0} {y0}")
    time.sleep(1.3)
    w, h = d.screen_size()
    try:
        if hold_edge:
            ex, ey = int(w * 0.985), int(h * 0.45)
            for i in range(1, 9):
                d.sh(f"input motionevent MOVE {x0 + (ex - x0) * i // 8} {y0 + (ey - y0) * i // 8}")
                time.sleep(0.05)
            for _ in range(15):
                time.sleep(1.6)
                d.sh(f"input motionevent MOVE {int(w * 0.80)} {ey}")  # stop paging while we look
                time.sleep(0.9)
                if check_empty():
                    break
                d.sh(f"input motionevent MOVE {ex} {ey}")
            else:
                d.sh(f"input motionevent MOVE {w // 2} {int(h * 0.1)}")
                d.sh("input keyevent KEYCODE_ESCAPE")
                d.sh(f"input motionevent CANCEL {w // 2} {int(h * 0.1)}")
                raise Guard("no empty page reached")
        last = None
        for (x, y) in path:
            if last is not None:
                lx, ly = last
                for i in range(1, 7):
                    d.sh(f"input motionevent MOVE {lx + (x - lx) * i // 6} {ly + (y - ly) * i // 6}")
                    time.sleep(0.04)
            else:
                d.sh(f"input motionevent MOVE {x} {y}")
            last = (x, y)
        time.sleep(0.8)
    finally:
        x, y = path[-1]
        d.sh(f"input motionevent UP {x} {y}")
    return True


def page_is_empty(d, mine=()):
    nodes = d.dump()
    # The dragged preview is a widget frame too (its placeholder says "Can't load widget"): not page content.
    drag = [n["bounds"] for n in nodes if n["text"] == "Can't load widget"]
    nodes = [n for n in nodes if n["text"] != "Can't load widget" and not any(
        n["bounds"][0] <= b[0] and n["bounds"][1] <= b[1] and n["bounds"][2] >= b[2] and n["bounds"][3] >= b[3] for b in drag)]
    return all(any(b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3] for b in mine)
               for n in _page_nodes(d, nodes) if n["clickable"] or "AppWidgetHostView" in n["cls"])


def place_all(d, label, kinds=("Large", "Wide", "Small")):
    """Places [kinds] on one new page; returns {bounds: kind} and leaves the launcher on that page."""
    placed = {}
    for k, kind in enumerate(kinds):
        before = {tuple(h["bounds"]) for h in d.hosts(d.dump())}
        open_picker(d, label)
        p = find_preview(d, label, SIZES[kind])
        # The preview image is above its label.
        px, py = p["center"][0], p["bounds"][1] - int(d.screen_size()[1] * 0.05)
        tx, ty = _sc(d, *TARGETS[kind])
        if k == 0:
            drag(d, px, py, [(tx, ty)], hold_edge=True, check_empty=lambda: page_is_empty(d))
        else:
            drag(d, px, py, [(tx, ty)])
        time.sleep(2.5)
        d.sh("input keyevent KEYCODE_BACK")  # closes the resize frame (the launcher stays)
        time.sleep(1)
        nodes = d.dump()
        new = [h for h in d.hosts(nodes) if tuple(h["bounds"]) not in before and h["desc"] == "Rimelight"]
        if len(new) != 1:
            raise Guard(f"{kind}: placed {len(new)} new widgets")
        placed[tuple(new[0]["bounds"])] = kind
        # The page must hold only what this tool placed.
        if not page_is_empty(d, mine=[list(b) for b in placed]):
            remove(d, list(new[0]["bounds"]))
            raise Guard(f"{kind} landed on a page with other things: removed again")
    d.page = {"hosts": placed}
    return placed


def remove(d, bounds):
    """Drags the widget at [bounds] to the launcher's Remove target."""
    x, y = (bounds[0] + bounds[2]) // 2, (bounds[1] + bounds[3]) // 2
    w, h = d.screen_size()
    d.sh(f"input motionevent DOWN {x} {y}")
    time.sleep(1.3)
    tx, ty = w // 2, int(h * 0.11)
    for i in range(1, 9):
        d.sh(f"input motionevent MOVE {x + (tx - x) * i // 8} {y + (ty - y) * i // 8}")
        time.sleep(0.05)
    time.sleep(1.0)
    d.sh(f"input motionevent UP {tx} {ty}")
    time.sleep(1.5)


def remove_all(d):
    """Removes every widget of this tool's page (the launcher then drops the empty page)."""
    for b in list(d.page["hosts"]):
        nodes = d.dump()
        d.expect("home", nodes)
        remove(d, list(b))
        d.page["hosts"].pop(b)
        if not d.page["hosts"]:
            break
        # The rest keep their frames.
    d.page = None
