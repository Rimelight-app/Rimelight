"""widget-soak's device layer: adb, the guard that runs before EVERY tap / key / swipe, uiautomator
dumps (kept in memory only), the player's state from `dumpsys media_session`, and reading the test
app's widgets from the launcher.

The guard: an input is sent only when the screen shows what the step expects:
  app    the test app is the top resumed activity;
  home   the launcher is on top AND it shows the widget page this tool made (the same widget frames
         as when they were placed, nothing else in the page area);
  shade  the notification shade is open and the step touches only the test app's media card;
  picker the launcher's widget picker (placing widgets).
Anything else: nothing is sent, Guard is raised, the step is recorded as skipped.
On a phone (--phone) the screen is never turned off and no other app is touched.
"""
import json
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET

from screen import Screen, grab

ADB = os.path.expanduser(os.environ.get("ADB", "~/android-sdk/platform-tools/adb"))
SYSTEMUI = "com.android.systemui"
STATE_NAMES = {"0": "NONE", "1": "STOPPED", "2": "PAUSED", "3": "PLAYING", "4": "FAST_FORWARDING", "5": "REWINDING",
               "6": "BUFFERING", "7": "ERROR", "8": "CONNECTING", "9": "SKIPPING_TO_PREVIOUS", "10": "SKIPPING_TO_NEXT",
               "11": "SKIPPING_TO_QUEUE_ITEM"}
# playWhenReady is what the widget shows: buffering while asked to play counts as playing.
PLAYING_STATES = {"PLAYING", "BUFFERING", "CONNECTING", "SKIPPING_TO_NEXT", "SKIPPING_TO_PREVIOUS", "SKIPPING_TO_QUEUE_ITEM"}
TIME = re.compile(r"^\d+:\d\d(:\d\d)?$")


class Guard(Exception):
    """The screen isn't what the step expects: nothing was sent."""


class Dev:
    def __init__(self, serial, app, phone=False):
        self.serial = serial
        self.app = app
        self.phone = phone
        self.launcher = None
        self.page = None  # the widget page's signature (see remember_page)
        self.size = None
        self.screen = Screen()  # reads the widgets from screenshots when uiautomator can't (screen.py)
        self.screen_reads = 0
        self.no_idle = False  # uiautomator said "could not get idle state" on the home screen (1.6.6 on)

    # ------------------------------------------------------------------ adb

    def adb(self, *args, check=True, timeout=60, binary=False):
        r = subprocess.run([ADB, "-s", self.serial, *args], capture_output=True, timeout=timeout, text=not binary)
        if check and r.returncode != 0:
            raise RuntimeError(f"adb {' '.join(args)}: {r.stderr if not binary else r.stderr.decode(errors='replace')}")
        return r.stdout

    def sh(self, cmd, check=False, timeout=60):
        return self.adb("shell", cmd, check=check, timeout=timeout)

    def uptime_ms(self):
        return int(float(self.sh("cat /proc/uptime").split()[0]) * 1000)

    def screen_size(self):
        if self.size is None:
            m = re.search(r"(\d+)x(\d+)", self.sh("wm size"))
            self.size = (int(m.group(1)), int(m.group(2)))
        return self.size

    def dims(self, nodes):
        """The window's width and height as the dump gives them (the app may be in landscape while
        the launcher stays portrait: `wm size` is the portrait size)."""
        if nodes:
            return max(n["bounds"][2] for n in nodes), max(n["bounds"][3] for n in nodes)
        return self.screen_size()

    def home_package(self):
        if self.launcher is None:
            out = self.sh("cmd role get-role-holders android.app.role.HOME").strip()
            self.launcher = out.split(";")[0].strip() or None
        return self.launcher

    def top(self):
        out = self.sh("dumpsys activity activities | grep -m1 topResumedActivity")
        m = re.search(r"u0 ([\w.]+)/", out)
        return m.group(1) if m else None

    def screen_on(self):
        out = self.sh("dumpsys power | grep -m1 -E 'mWakefulness='")
        return "Awake" in out

    def keyguard(self):
        return "isKeyguardShowing=true" in self.sh("dumpsys window | grep -m1 isKeyguardShowing")

    def pid(self):
        return self.sh(f"pidof {self.app}").strip()

    # ------------------------------------------------------------------ the screen

    def grab(self):
        return grab(ADB, self.serial)

    def _screen_nodes(self):
        self.screen_reads += 1
        img = self.grab()
        nodes = self.screen.nodes(img, self.home_package(), self.app)
        if not nodes and not self.phone and img is not None and os.environ.get("SOAK_DEBUG_DIR"):
            # Emulators only (a phone's screen may show the owner's things): the screen the page check refused.
            import numpy as np
            np.save(os.path.join(os.environ["SOAK_DEBUG_DIR"], f"refused-{self.screen_reads}.npy"), img[::2, ::2].astype("uint8"))
        return nodes

    def dump(self):
        """The view tree (in memory only; never saved: on a phone it may show the owner's things).

        On the launcher with this tool's page known: while the test app plays (1.6.6's Large widget
        ticks its time, so uiautomator gets no idle screen) or when uiautomator says so, the widgets
        are read from a screenshot (screen.py). Every dump that works there teaches the reader."""
        home = self.page is not None and self.top() == self.home_package()
        if home and self.no_idle and self.screen.ready() and (self.media() or {}).get("playing"):
            return self._screen_nodes()
        before = self.grab() if home else None
        out = ""
        for _ in range(6):
            out = self.sh("uiautomator dump /sdcard/rl-soak-ui.xml 2>&1 | head -c 300; echo; cat /sdcard/rl-soak-ui.xml; rm -f /sdcard/rl-soak-ui.xml", timeout=30)
            if "<hierarchy" in out and "</hierarchy>" in out:
                break
            if "could not get idle state" in out and home:
                self.no_idle = True
                return self._screen_nodes() if self.screen.ready() else []
            time.sleep(0.4)
        else:
            return []
        out = out[out.index("<hierarchy"): out.rindex("</hierarchy>") + len("</hierarchy>")]
        nodes = []
        for n in ET.fromstring(out).iter("node"):
            b = [int(x) for x in re.findall(r"-?\d+", n.get("bounds", "[0,0][0,0]"))]
            nodes.append({
                "text": n.get("text", ""), "desc": n.get("content-desc", ""), "pkg": n.get("package", ""),
                "cls": n.get("class", ""), "bounds": b, "center": ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2),
                "clickable": n.get("clickable") == "true", "checked": n.get("checked") == "true",
                "checkable": n.get("checkable") == "true",
            })
        if home and before is not None and self.on_page(nodes):
            ws = self.widgets(nodes)
            self.screen.learn(ws, nodes, before, self.grab)
        return nodes

    @staticmethod
    def find(nodes, label, exact=True, desc_only=False):
        for n in nodes:
            vals = (n["desc"],) if desc_only else (n["text"], n["desc"])
            for v in vals:
                if v and ((v == label) if exact else (label in v)):
                    return n
        return None

    # ------------------------------------------------------------------ guarded input

    def expect(self, where, nodes=None):
        """Raises Guard unless the screen is [where] (see the module doc). Returns the dump it used."""
        top = self.top()
        if self.phone and not self.screen_on():
            raise Guard("screen off")
        if self.keyguard():
            raise Guard("keyguard showing")
        if where == "app":
            if top != self.app:
                raise Guard(f"top is {top}, not {self.app}")
            return nodes
        if where in ("home", "picker"):
            if top != self.home_package():
                raise Guard(f"top is {top}, not the launcher")
            if where == "home":
                nodes = nodes if nodes is not None else self.dump()
                if any(n["pkg"] == SYSTEMUI and n["text"] for n in nodes):
                    raise Guard("the shade is open")
                if self.page is not None and not self.on_page(nodes):
                    raise Guard("the launcher isn't on the widget test page")
            return nodes
        if where == "shade":
            nodes = nodes if nodes is not None else self.dump()
            if not any(n["pkg"] == SYSTEMUI for n in nodes):
                raise Guard("the shade isn't open")
            return nodes
        raise ValueError(where)

    # "Playing on Rimelight desktop … Continue here" / "Paused on … Continue": tapping it would take
    # over another device's queue (on a phone: the owner's own playback). No tap ever lands near it.
    BAR = re.compile(r"^(Playing|Paused|Saved|Continued) (on|by) ")

    def no_tap_zones(self, nodes):
        bar = [n for n in nodes if n["pkg"] == self.app and (
            self.BAR.match(n["text"]) or n["text"] in ("Continue", "Continue here") or n["desc"] in ("Continue", "Continue here"))]
        if not bar:
            return []
        return [(min(n["bounds"][1] for n in bar) - 40, max(n["bounds"][3] for n in bar) + 40)]

    def tap(self, where, x, y, nodes=None, allow_bar=False):
        self.expect(where, nodes)
        if where == "app" and not allow_bar:
            nodes = nodes if nodes is not None else self.dump()
            for y0, y1 in self.no_tap_zones(nodes):
                if y0 <= y <= y1:
                    raise Guard(f"tap {x},{y} is on the handoff bar: nothing tapped")
        self.sh(f"input tap {x} {y}")

    def key(self, where, code):
        self.expect(where)
        self.sh(f"input keyevent {code}")

    def swipe(self, where, x1, y1, x2, y2, ms=300):
        self.expect(where)
        self.sh(f"input swipe {x1} {y1} {x2} {y2} {ms}")

    def home(self):
        """HOME, only from the test app (or the launcher itself)."""
        top = self.top()
        if top not in (self.app, self.home_package()):
            raise Guard(f"HOME not sent: top is {top}")
        self.sh("input keyevent KEYCODE_HOME")

    def start_app(self):
        self.sh(f"am start -n {self.app}/com.tonihk00.clearplay.MainActivity")

    # ------------------------------------------------------------------ the player

    def media(self):
        """The test app's media session: {state, playing, title} or None (no session: process gone)."""
        out = self.sh("dumpsys media_session")
        i = out.find(f"package={self.app}\n")
        if i < 0:
            i = out.find(f"package={self.app}\r")
        if i < 0:
            return None
        block = out[i:i + 4000]
        nxt = block.find("package=", 20)
        if nxt > 0:
            block = block[:nxt]
        m = re.search(r"state=PlaybackState \{state=(\w+)(?:\(\d+\))?", block)
        d = re.search(r"metadata: ?size=(\d+), description=(.*?)(?:, |\n)", block)
        if not m:
            return None
        state = STATE_NAMES.get(m.group(1), m.group(1))
        title = d.group(2) if d and d.group(1) != "0" and d.group(2) not in ("null", "") else None
        return {"state": state, "playing": state in PLAYING_STATES, "title": title}

    def other_session_states(self):
        """Every other app's session state (the phone guard: never start the owner's real app)."""
        out = self.sh("dumpsys media_session")
        res = {}
        for m in re.finditer(r"package=([\w.]+)\s*\n(.*?)state=PlaybackState \{state=(\w+)", out, re.S):
            if m.group(1) != self.app:
                res[m.group(1)] = STATE_NAMES.get(m.group(3), m.group(3))
        return res

    # ------------------------------------------------------------------ the widgets

    def hosts(self, nodes):
        """The widget frames on screen: AppWidgetHostView nodes labelled Rimelight."""
        return [n for n in nodes if "AppWidgetHostView" in n["cls"] or (n["desc"] == "Rimelight" and n["pkg"] == self.home_package() and not n["text"])]

    def widgets(self, nodes):
        """{kind: {title, playing, texts}} for each placed widget (kind from where it was placed)."""
        out = {}
        hosts = [h for h in self.hosts(nodes) if self.page is None or tuple(h["bounds"]) in self.page["hosts"]]
        for h in hosts:
            b = h["bounds"]
            inside = [n for n in nodes if n is not h and b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3]]
            texts = [n["text"] for n in inside if n["text"]]
            descs = [n["desc"] for n in inside if n["desc"]]
            title = next((t for t in texts if not TIME.match(t) and not t.startswith("Up next")), None)
            unverified = title == "?"  # read from the screen, a title not learned yet
            if unverified:
                title = None
            playing = True if "Pause" in descs else False if "Play" in descs else None
            kind = self.page["hosts"].get(tuple(b), "?") if self.page else f"{b}"
            out[kind] = {"title": title, "playing": playing, "texts": texts, "descs": descs, "bounds": b,
                         "how": "screen" if any(n.get("screen") for n in inside) else "dump", "unverified": unverified}
        return out

    def remember_page(self, nodes, kinds):
        """After placing: the widget page's signature = its widget frames ([kinds]: bounds → kind)."""
        self.page = {"hosts": {tuple(k): v for k, v in kinds.items()}}

    def on_page(self, nodes):
        frames = {tuple(h["bounds"]) for h in self.hosts(nodes)}
        if frames != set(self.page["hosts"]):
            return False
        # Nothing else in the page area (an app icon or folder means another page).
        top = min(b[1] for b in self.page["hosts"]) - 10
        bottom = max(b[3] for b in self.page["hosts"]) + 10
        for n in nodes:
            if n["pkg"] != self.home_package() or not (n["text"] or n["desc"]):
                continue
            if n["clickable"] and top <= n["center"][1] <= bottom and not any(
                    b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3] for b in self.page["hosts"]):
                return False
        return True

    def save_page(self, path):
        with open(path, "w") as f:
            json.dump({"hosts": [[list(k), v] for k, v in self.page["hosts"].items()]}, f)

    def load_page(self, path):
        with open(path) as f:
            d = json.load(f)
        self.page = {"hosts": {tuple(k): v for k, v in d["hosts"]}}
