"""Drives an Android device through adb + `uiautomator dump`: find views by text or
content description, tap them, wait for them. Used by the end-to-end handoff tests."""
import os, re, subprocess, time, xml.etree.ElementTree as ET

SERIAL = os.environ.get("ANDROID_SERIAL", "emulator-5554")
ADB = os.path.expanduser("~/android-sdk/platform-tools/adb")


def adb(*args, check=True, timeout=60):
    r = subprocess.run([ADB, "-s", SERIAL, *args], capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.strip()}")
    return r.stdout


_size = None


def screen_size():
    """(width, height) in pixels of the device under test."""
    global _size
    if _size is None:
        m = re.search(r"(\d+)x(\d+)", adb("shell", "wm size"))
        _size = (int(m.group(1)), int(m.group(2))) if m else (1080, 2400)
    return _size


def sx(x):
    """A 1080x2400 x coordinate scaled to this screen."""
    return int(x * screen_size()[0] / 1080)


def sy(y):
    """A 1080x2400 y coordinate scaled to this screen."""
    return int(y * screen_size()[1] / 2400)


def shell(cmd, **kw):
    return adb("shell", cmd, **kw)


def dump():
    """The current view tree as a list of nodes (dict with text, desc, bounds, center)."""
    for _ in range(5):
        out = shell("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml", check=False)
        if "<hierarchy" in out:
            break
        time.sleep(0.5)
    else:
        return []
    out = out[out.index("<?xml"):] if "<?xml" in out else out[out.index("<hierarchy"):]
    root = ET.fromstring(out[: out.rindex("</hierarchy>") + len("</hierarchy>")])
    nodes = []
    for n in root.iter("node"):
        b = [int(x) for x in re.findall(r"\d+", n.get("bounds", "[0,0][0,0]"))]
        nodes.append({
            "text": n.get("text", ""), "desc": n.get("content-desc", ""), "bounds": b,
            "center": ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2),
            "clickable": n.get("clickable") == "true", "enabled": n.get("enabled") == "true",
            "checked": n.get("checked") == "true", "scrollable": n.get("scrollable") == "true",
            "checkable": n.get("checkable") == "true",
        })
    return nodes


def find(label, exact=False, nodes=None):
    nodes = nodes if nodes is not None else dump()
    for n in nodes:
        for v in (n["text"], n["desc"]):
            if v and ((v == label) if exact else (label in v)):
                return n
    return None


def texts(nodes=None):
    nodes = nodes if nodes is not None else dump()
    return [n["text"] or n["desc"] for n in nodes if n["text"] or n["desc"]]


def wait(label, timeout=20, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        n = find(label, exact)
        if n:
            return n
        time.sleep(0.7)
    raise TimeoutError(f"'{label}' not on screen; saw: {texts()[:40]}")


def wait_gone(label, timeout=20, exact=False):
    end = time.time() + timeout
    while time.time() < end:
        if not find(label, exact):
            return True
        time.sleep(0.7)
    raise TimeoutError(f"'{label}' still on screen")


def tap_xy(x, y):
    shell(f"input tap {x} {y}")


def tap(label, timeout=20, exact=False):
    n = wait(label, timeout, exact)
    tap_xy(*n["center"])
    return n


def type_text(s):
    shell("input text " + "'" + s.replace(" ", "%s").replace("'", "") + "'")


def key(code):
    shell(f"input keyevent {code}")


def swipe(x1, y1, x2, y2, ms=300):
    shell(f"input swipe {x1} {y1} {x2} {y2} {ms}")


def scroll_to(label, exact=False, tries=12, up=False):
    """Scrolls the screen until [label] shows (screen centre swipes)."""
    for _ in range(tries):
        n = find(label, exact)
        if n:
            return n
        if up:
            swipe(sx(540), sy(700), sx(540), sy(1700), 350)
        else:
            swipe(sx(540), sy(1700), sx(540), sy(700), 350)
        time.sleep(0.8)
    raise TimeoutError(f"'{label}' not found after scrolling")


def screenshot(path):
    """Saves a PNG of the screen (for the record when something fails)."""
    data = subprocess.run([ADB, "-s", SERIAL, "exec-out", "screencap", "-p"], capture_output=True, timeout=30).stdout
    with open(path, "wb") as f:
        f.write(data)


def media_state(package):
    """The app's media session as dumpsys reports it: state, position (ms, now), queue item id, title."""
    out = shell("dumpsys media_session")
    # (The whole name: a second Rimelight, .rtest or .debug, begins with the same one.)
    found = re.search(rf"package={re.escape(package)}\s", out)
    if found is None:
        return None
    block = out[found.start():found.start() + 4000]
    # Android 10+: "state=PLAYING(3)", "metadata: size=…"; Android 8/9: "state=3", "metadata:size=…".
    m = re.search(r"state=PlaybackState \{state=(\w+)(?:\(\d+\))?, position=(\d+), buffered position=\d+, speed=([\d.]+), updated=(\d+).*?active item id=(-?\d+)", block, re.S)
    d = re.search(r"metadata: ?size=\d+, description=(.*?), ", block)
    if not m:
        return None
    state, pos, speed, updated, item = m.group(1), int(m.group(2)), float(m.group(3)), int(m.group(4)), int(m.group(5))
    names = {"0": "NONE", "1": "STOPPED", "2": "PAUSED", "3": "PLAYING", "4": "FAST_FORWARDING", "5": "REWINDING",
             "6": "BUFFERING", "7": "ERROR", "8": "CONNECTING", "9": "SKIPPING_TO_PREVIOUS", "10": "SKIPPING_TO_NEXT",
             "11": "SKIPPING_TO_QUEUE_ITEM"}
    state = names.get(state, state)
    if state == "PLAYING":
        now = int(float(shell("cat /proc/uptime").split()[0]) * 1000)
        # dumpsys "updated" is elapsedRealtime; /proc/uptime is close to it on the emulator.
        pos += int(max(0, now - updated) * speed)
    return {"state": state, "position": pos, "item": item, "title": d.group(1) if d else None}


def switch_state(label, nodes=None):
    """(checked, node) of the switch row that holds [label]."""
    nodes = nodes if nodes is not None else dump()
    t = find(label, exact=True, nodes=nodes)
    if not t:
        return None, None
    x, y = t["center"]
    rows = [n for n in nodes if n["checkable"] and n["bounds"][0] <= x <= n["bounds"][2] and n["bounds"][1] <= y <= n["bounds"][3]]
    if not rows:
        return None, t
    return rows[0]["checked"], rows[0]


# Since 1.8.1 Settings is a short first screen; everything else stands on the pages behind it.
SETTINGS_PAGES = {
    "Server": ["Add a server", "Sign out"], "Playback": ["Playback source", "Sleep timer", "Scrobble plays", "Continue on other devices", "Keep playing similar music", "Bit-perfect USB output"],
    "Streaming and downloads": ["On Wi-Fi", "On mobile data", "Download quality", "Download on Wi-Fi only"], "Library": ["Scan library", "Reload library", "Music on this phone"],
    "Appearance": ["Theme", "Background", "Live glass blur", "Live covers", "App icon", "Widget"], "Storage and backup": ["Remove all downloads", "Cover cache", "Back up and restore"],
}


def settings(label=None):
    """Opens Settings and, where [label] has moved to a page of its own (1.8.1), that page. Then as before: scroll to it."""
    h = screen_size()[1]
    for _ in range(6):
        nodes = dump()
        if find("Storage and backup", exact=True, nodes=nodes) and find("Appearance", exact=True, nodes=nodes): break
        on = [n for n in nodes if n["text"] == "Settings" and n["center"][1] > h * .85]
        if any(n["desc"] == "Back" and n["center"][1] < h * .2 for n in nodes): key("KEYCODE_BACK")
        elif find("Playback source", exact=True, nodes=nodes) or find("APPEARANCE", exact=True, nodes=nodes) or find("SERVERS", exact=True, nodes=nodes): return  # 1.8.0: one page
        elif on: tap_xy(*on[-1]["center"])
        else: key("KEYCODE_BACK")
        time.sleep(1.5)
    page = next((p for p, rows in SETTINGS_PAGES.items() if label in rows), None)
    if page is None: return
    row = [n for n in dump() if n["text"] == page and h * .1 < n["center"][1] < h * .85]
    tap_xy(*row[0]["center"]); time.sleep(1.5)
