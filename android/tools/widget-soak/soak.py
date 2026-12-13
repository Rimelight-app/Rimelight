#!/usr/bin/env python3
"""widget-soak (Rimelight for Android 1.6.6 §1.5): random actions from every source that can change
what plays, and after each one a check that every placed widget shows the player's current song and
play state (read from the launcher with uiautomator, or from a screenshot while playing: screen.py;
the player from `dumpsys media_session`).

  python3 soak.py place  --serial S --app PKG --label "Rimelight debug" --out DIR
  python3 soak.py run    --serial S --app PKG --out DIR [--actions 1000] [--seed N] [--phone]
  python3 soak.py remove --serial S --app PKG --out DIR

place   puts the three sizes on a NEW, EMPTY home-screen page (the launcher's widget picker; see
        place.py) and saves the page's signature to DIR/page.json; run and remove use it.
run     N actions. After each: wait 1 s, read the widgets and the player; a widget that differs is
        a MISMATCH: it is read again 3 s later ("late" or "stuck") and the trace window around it is
        saved (the app's widget trace: run-as for a debuggable app, else its logcat tag).
remove  takes this tool's widgets off again (the launcher drops the empty page).

Sources: widget buttons (each size), media keys (`cmd media_session dispatch`), the app's own
buttons (full player next / previous / play / pause), seeks, a song ending (seek near the end),
queue edits (remove a song from the queue panel, jump to a song), the app to the front and back,
the notification's media controls, the process killed (`am kill`), and on EMULATORS ONLY: the
process killed hard (kill -9, as a low-memory kill), Continue (a queue saved by a pretend desktop;
needs --continue), a slow cover server (the fault proxy; needs --proxy), screen off / on.

--phone: the owner's phone rules: no emulator-only source; every input only after the guard (the
test app on top, or the launcher on this tool's page, or the shade with the test app's card);
media keys only while the test app is the one that played last (it is playing, or no other app's
session ever played); refuses to start unless the media volume is 0.

Results: DIR/actions.jsonl (one line per action), DIR/mismatches.jsonl (with the trace window),
DIR/summary.json. One command, so later releases run it again.
"""
import argparse
import json
import os
import random
import re
import subprocess
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from device import Dev, Guard  # noqa: E402
from screen import SAME_TEXT  # noqa: E402
import place  # noqa: E402

TRACE_TAG = "RimelightWidgetTrace"
SETTLE_S = 1.0
RECHECK_S = 3.0


class Soak:
    def __init__(self, a):
        self.a = a
        self.d = Dev(a.serial, a.app, phone=a.phone)
        self.rng = random.Random(a.seed)
        os.makedirs(a.out, exist_ok=True)
        self.d.load_page(os.path.join(a.out, "page.json"))
        self.last_title = None
        self.slow = False
        self.card = None
        self.counts = {}
        self.mismatches = 0
        self.unverified = 0      # screen reads of a title not learned yet (resolved later when possible)
        self.pending = []        # those reads: {k, kind, v, mask, want}
        self.resolved = 0
        self.d.screen.on_title = self.resolve
        self.log = open(os.path.join(a.out, "actions.jsonl"), "a")
        self.mlog = open(os.path.join(a.out, "mismatches.jsonl"), "a")
        self.debuggable = "DEBUGGABLE" in self.d.sh(f"dumpsys package {a.app} | grep -m1 -E 'flags=\\['")

    # ------------------------------------------------------------------ helpers

    def wait_top(self, pkg, timeout=8):
        end = time.time() + timeout
        while time.time() < end:
            if self.d.top() == pkg:
                return True
            time.sleep(0.3)
        return False

    def go_home(self, verify=True):
        """Back to this tool's widget page (HOME, then the page check unless [verify] is False: the
        check's own read looks at the page anyway)."""
        top = self.d.top()
        if top == self.d.app:
            self.d.home()
        elif top != self.d.home_package():
            raise Guard(f"top is {top}")
        if not verify:
            return None
        time.sleep(1.0)
        nodes = self.d.dump()
        if any(n["pkg"] == "com.android.systemui" and n["text"] for n in nodes):
            self.d.sh("input keyevent KEYCODE_BACK")
            time.sleep(0.8)
            nodes = self.d.dump()
        if not self.d.on_page(nodes) and self.a.phone:
            # Never swipe through the owner's pages to look for it; only look again (a widget being
            # redrawn can leave one dump incomplete).
            for _ in range(2):
                time.sleep(1.0)
                nodes = self.d.dump()
                if self.d.on_page(nodes):
                    break
            else:
                raise Guard("HOME did not land on the widget page")
        if not self.d.on_page(nodes):
            nodes = self.find_page()
        return nodes

    def find_page(self):
        """Emulators: the launcher shows another page: quick swipes (never a long-press) toward the
        last page, where this tool's page is, until it shows."""
        w, h = self.d.screen_size()
        for _ in range(8):
            self.d.expect("picker")  # the launcher on top, nothing else
            self.d.sh(f"input swipe {int(w * 0.85)} {int(h * 0.45)} {int(w * 0.15)} {int(h * 0.45)} 120")
            time.sleep(1.0)
            nodes = self.d.dump()
            if self.d.on_page(nodes):
                return nodes
        raise Guard(f"the widget page wasn't found (screen reads {self.d.screen_reads}, last glyph diffs {self.d.screen.last_diffs})")

    def open_app(self):
        self.d.start_app()
        if not self.wait_top(self.d.app):
            raise Guard("the app didn't come to the front")
        time.sleep(1.2)

    def full_player(self):
        """The app's full player is open (opens it from the mini player); returns the dump."""
        for _ in range(4):
            nodes = self.d.dump()
            if self.d.find(nodes, "Close", desc_only=True) and self.d.find(nodes, "Queue", desc_only=True):
                return nodes
            w, h = self.d.dims(nodes)
            # The mini player: a Play/Pause button with Next on the same row, in the lower part of the
            # window (portrait: the dock above the tabs; landscape: higher up, above the content rows).
            # Its body is tapped: the title in that row, else left of the buttons.
            m = self.d.media()
            row = None
            for b in sorted((n for n in nodes if n["desc"] in ("Play", "Pause") and n["center"][1] > h * 0.4),
                            key=lambda n: -n["center"][1]):
                y = b["center"][1]
                if not any(n["desc"] == "Next" and abs(n["center"][1] - y) < 60 for n in nodes):
                    continue
                texts = [n for n in nodes if n["text"] and abs(n["center"][1] - y) < 80 and n["center"][0] < b["center"][0]]
                title = next((n for n in texts if m and m["title"] and (n["text"] == m["title"] or n["text"].startswith(m["title"] + ","))), None)
                row = title or (texts[0] if texts else {"center": (max(40, b["center"][0] - int(w * 0.3)), y)})
                break
            if row is None:
                low = [(n["text"][:24] or n["desc"][:24], n["center"][1]) for n in nodes
                       if n["pkg"] == self.d.app and (n["text"] or n["desc"]) and n["center"][1] > h * 0.6]
                raise Guard(f"no mini player ({len(nodes)} nodes, player {m and m['title']!r}, lower part: {low[:8]})")
            self.d.tap("app", *row["center"], nodes=nodes)
            time.sleep(1.5)
        raise Guard("full player didn't open")

    def ensure_queue(self):
        """Something to play: a session with a song. Else start one in the app: --start shuffle
        (Library → Shuffle library) or search:<album>|<album>… (Search → the album → a random song)."""
        m = self.d.media()
        if m and m["title"] and (self.a.start_match is None or re.match(self.a.start_match, m["title"])):
            return
        self.start_music()

    def start_music(self, album=None, first=False):
        self.open_app()
        # Not in the full player (its own screen has no tabs).
        nodes = self.d.dump()
        h = self.d.dims(nodes)[1]
        c = self.d.find(nodes, "Close", desc_only=True)
        if c and self.d.find(nodes, "Queue", desc_only=True):
            self.d.tap("app", *c["center"], nodes=nodes)
            time.sleep(1.2)
            if self.d.top() != self.d.app:
                # A full player opened from the widget or the notification is a screen of its own:
                # Close goes back to where it came from (home). The run starts the app afresh.
                self.d.sh(f"am force-stop {self.d.app}")
                time.sleep(1)
                self.open_app()
                time.sleep(3)
        if self.a.start.startswith("search:"):
            album = album or self.rng.choice(self.a.start[len("search:"):].split("|"))
            for _ in range(10):
                nodes = self.d.dump()
                tab = next((n for n in nodes if n["text"] == "Search" and n["center"][1] > h * 0.85), None)
                if tab:
                    self.d.tap("app", *tab["center"], nodes=nodes)
                    time.sleep(1.2)
                    nodes = self.d.dump()
                c = self.d.find(nodes, "Clear")
                if c:
                    self.d.tap("app", *c["center"], nodes=nodes)
                    time.sleep(0.6)
                    nodes = self.d.dump()
                # The field: its hint when empty, else the text field itself (a search left typed in, e.g.
                # by another tool, keeps its text after Clear while the screen settles).
                f = self.d.find(nodes, "Songs, albums, artists") or next(
                    (n for n in nodes if n["cls"].endswith("EditText") and n["pkg"] == self.a.app), None)
                if f:
                    if f["text"] and f["text"] != "Songs, albums, artists":
                        self.d.tap("app", *f["center"], nodes=nodes)
                        time.sleep(0.4)
                        self.d.expect("app")
                        self.d.sh("input keyevent KEYCODE_MOVE_END; input keyevent --longpress " + " ".join(["KEYCODE_DEL"] * 40))
                        time.sleep(0.6)
                        nodes = self.d.dump()
                    self.d.tap("app", *f["center"], nodes=nodes)
                    time.sleep(0.6)
                    self.d.expect("app")
                    self.d.sh("input text '" + album.replace(" ", "%s") + "'")
                    time.sleep(2.5)
                    break
                # Nothing to use yet: a cold start draws its first screen after a few seconds (Back here
                # would leave the app from its first screen). A cold start may not be on top yet.
                if not self.wait_top(self.d.app, 6):
                    raise Guard("the app didn't come to the front")
                time.sleep(1.5)
            else:
                raise Guard("search field not found")
            nodes = self.d.dump()
            hit = next((n for n in nodes if n["text"] == album and n["center"][1] > h * 0.2), None)
            if not hit:
                raise Guard(f"album {album} not found")
            self.d.tap("app", *hit["center"], nodes=nodes)
            time.sleep(2.5)
            nodes = self.d.dump()
            rows = sorted([n for n in nodes if re.match(r"^Widget [AB]\d$", n["text"]) and n["center"][1] > h * 0.3],
                          key=lambda n: n["center"][1])
            if not rows:
                raise Guard("no song rows on the album page")
            self.d.tap("app", *(rows[0] if first else self.rng.choice(rows))["center"], nodes=nodes)
            time.sleep(3)
            return
        nodes = self.d.dump()
        lib = next((n for n in nodes if n["text"] == "Library" and n["center"][1] > h * 0.85), None)
        if lib:
            self.d.tap("app", *lib["center"], nodes=nodes)
            time.sleep(1.5)
            nodes = self.d.dump()
        s = self.d.find(nodes, "Shuffle library")
        if not s:
            raise Guard("no Shuffle library row")
        self.d.tap("app", *s["center"], nodes=nodes)
        time.sleep(3)

    # ------------------------------------------------------------------ the sources

    def widget_button(self):
        nodes = self.go_home()
        ws = self.d.widgets(nodes)
        choice = self.rng.choice(["Next", "Next", "Previous", "Toggle"])
        cands = []
        for kind, w in ws.items():
            b = w["bounds"]
            for n in nodes:
                if not (b[0] <= n["center"][0] <= b[2] and b[1] <= n["center"][1] <= b[3]):
                    continue
                if (choice == "Toggle" and n["desc"] in ("Play", "Pause")) or n["desc"] == choice:
                    cands.append((kind, n))
        if not cands:
            raise Guard(f"no {choice} button on the widgets")
        kind, n = self.rng.choice(cands)
        self.d.tap("home", *n["center"], nodes=nodes)
        return f"widget {kind} {n['desc']}"

    def media_key(self):
        cmd = self.rng.choice(["next", "next", "previous", "play-pause"])
        if self.a.phone:
            m = self.d.media()
            others = self.d.other_session_states()
            played_elsewhere = [p for p, s in others.items() if s not in ("NONE", "STOPPED")]
            if not (m and m["playing"]) and played_elsewhere:
                raise Guard(f"media key not sent: the test app isn't playing and {played_elsewhere} has a state")
        self.go_home()
        self.d.sh(f"cmd media_session dispatch {cmd}")
        return f"media key {cmd}"

    def app_button(self):
        self.open_app()
        nodes = self.full_player()
        b = self.rng.choice(["Next", "Next", "Previous", "Toggle"])
        n = self.d.find(nodes, "Pause", desc_only=True) or self.d.find(nodes, "Play", desc_only=True) if b == "Toggle" else self.d.find(nodes, b, desc_only=True)
        if not n:
            raise Guard(f"no {b} in the full player")
        self.d.tap("app", *n["center"], nodes=nodes)
        time.sleep(0.4)
        self.go_home(verify=False)
        return f"app {n['desc']}"

    def _seek_bar(self, nodes):
        times = [n for n in nodes if n["text"] and re.match(r"^\d+:\d\d$", n["text"])]
        if len(times) < 2:
            raise Guard("no seek bar times")
        # The lowest pair of times: elapsed (left) and duration (right), the bar just above them.
        y = max(n["bounds"][1] for n in times)
        row = sorted([n for n in times if abs(n["bounds"][1] - y) < 20], key=lambda n: n["center"][0])
        left, right = row[0]["bounds"][0], row[-1]["bounds"][2]
        bar_y = y - int(12 * self.d.screen_size()[0] / 411)
        return left, right, bar_y

    def seek(self, frac=None, label="seek"):
        self.open_app()
        nodes = self.full_player()
        left, right, y = self._seek_bar(nodes)
        frac = self.rng.uniform(0.05, 0.9) if frac is None else frac
        self.d.tap("app", int(left + (right - left) * frac), y, nodes=nodes)
        time.sleep(0.4)
        self.go_home(verify=False)
        return f"{label} {frac:.2f}"

    def song_end(self):
        before = (self.d.media() or {}).get("title")
        r = self.seek(0.992, "song end (seek to 99 %)")
        end = time.time() + 12
        while time.time() < end:
            m = self.d.media()
            if not m or m["title"] != before:
                break
            time.sleep(0.4)
        return r

    def queue_edit(self):
        self.open_app()
        nodes = self.full_player()
        q = self.d.find(nodes, "Queue", desc_only=True)
        self.d.tap("app", *q["center"], nodes=nodes)
        time.sleep(1.5)
        nodes = self.d.dump()
        removes = [n for n in nodes if n["desc"] == "Remove"]
        if removes and self.rng.random() < 0.6:
            n = removes[0] if self.rng.random() < 0.5 else self.rng.choice(removes)
            self.d.tap("app", *n["center"], nodes=nodes)
            what = "queue remove"
        else:
            # Jump to a song: a row's title (rows with a Remove button are the other songs).
            if not removes:
                raise Guard("no other song in the queue")
            n = self.rng.choice(removes)
            row = [m for m in nodes if m["text"] and abs(m["center"][1] - n["center"][1]) < 40 and m["center"][0] < n["center"][0] - 100]
            if not row:
                raise Guard("no queue row text")
            self.d.tap("app", *row[0]["center"], nodes=nodes)
            what = "queue jump"
        time.sleep(0.6)
        nodes = self.d.dump()
        q = self.d.find(nodes, "Queue", desc_only=True)
        if q:
            self.d.tap("app", *q["center"], nodes=nodes)  # panel closed again
        time.sleep(0.3)
        self.go_home(verify=False)
        return what

    def front_back(self):
        self.open_app()
        time.sleep(self.rng.uniform(0.3, 2.5))
        self.go_home(verify=False)
        return "app front, back"

    def _shade_open(self):
        w, h = self.d.screen_size()
        self.d.swipe("home", w // 2, 5, w // 2, int(h * 0.6), 300)
        time.sleep(1.5)
        # In memory only: the shade holds other notifications. While a song plays, uiautomator gets
        # no idle screen (the card's progress moves) and dumps the launcher instead.
        nodes = self.d.dump()
        return nodes if any(n["pkg"] == "com.android.systemui" for n in nodes) else None

    def _card(self, nodes, title):
        """The test app's media card in the shade: {Next, Previous, Play/Pause: (x, y)} or None."""
        h = self.d.screen_size()[1]
        t = [n for n in nodes if n["pkg"] == "com.android.systemui" and n["text"] and self.same_title(n["text"], title)]
        if not t:
            return None
        ty = t[0]["center"][1]
        if self.a.label and not any(n["pkg"] == "com.android.systemui" and n["desc"].endswith(f" from {self.a.label}") and
                                    abs(n["center"][1] - ty) < h * 0.12 for n in nodes):
            return None
        card = {}
        for n in nodes:
            names = {"Next": "Next", "Next track": "Next", "Previous": "Previous", "Previous track": "Previous", "Play": "Toggle", "Pause": "Toggle"}
            if n["pkg"] == "com.android.systemui" and n["desc"] in names and abs(n["center"][1] - ty) < h * 0.12:
                card[names[n["desc"]]] = n["center"]
        # Next or Previous is left out at the queue's end or start (the card shows only what works).
        return card if "Toggle" in card else None

    def calibrate_card(self):
        """Emulator: the media card's buttons, from a dump while paused (none comes while it plays)."""
        m = self.d.media()
        was = bool(m and m["playing"])
        if was:
            self.go_home()
            self.d.sh("cmd media_session dispatch pause")
            time.sleep(1.5)
        try:
            self.go_home()
            nodes = self._shade_open()
            self.card = self._card(nodes, (self.d.media() or {}).get("title")) if nodes else None
            print(f"media card: {self.card}", flush=True)
        finally:
            self.d.sh("input keyevent KEYCODE_BACK")
            time.sleep(0.8)
            if was:
                self.d.sh("cmd media_session dispatch play")
                time.sleep(1)

    def notification(self):
        m = self.d.media()
        if not m or not m["title"]:
            raise Guard("no media card to use")
        if self.a.phone and m["playing"]:
            raise Guard("notification on the phone only while paused (no idle dump while the card moves)")
        self.go_home()
        nodes = self._shade_open()
        if nodes is not None:
            card = self._card(nodes, m["title"])
            if card is None:
                self.d.sh("input keyevent KEYCODE_BACK")
                raise Guard("the test app's media card isn't in the shade")
            self.card = card
            how = "dump"
        elif not self.a.phone and self.card:
            card, how = self.card, "calibrated"  # emulator: only the test app plays there
        else:
            self.d.sh("input keyevent KEYCODE_BACK")
            raise Guard("no dump of the shade yet to find the card")
        b = self.rng.choice([k for k in ["Next", "Next", "Previous", "Toggle"] if k in card])
        if how == "dump":
            self.d.tap("shade", *card[b], nodes=nodes)
        else:
            self.d.sh(f"input tap {card[b][0]} {card[b][1]}")
        time.sleep(0.3)
        self.d.sh("input keyevent KEYCODE_BACK")
        time.sleep(0.6)
        return f"notification {b} ({how})"

    def learn_albums(self):
        """--start search:…: each album from its first song, walked paused to its end, so the screen
        reader knows every title the run can meet (queue edits and Continue use these albums)."""
        for album in self.a.start[len("search:"):].split("|"):
            self.start_music(album, first=True)
            self.go_home(verify=False)
            self.d.sh("cmd media_session dispatch pause")
            time.sleep(1.5)
            self.learn_queue(back=False)

    def learn_queue(self, n=None, back=True):
        """Before the run, paused: the screen reader (screen.py) learns the page and each queued
        song's title line from dumps (1.6.6's Large widget ticks while playing: no dump then).
        Media keys back to the queue's start, on to its end (up to [n] songs each way), then back
        to the song it started on."""
        n = n or self.a.learn or (200 if self.a.phone else 30)
        m = self.d.media()
        if not m or not m["title"]:
            return

        def walk(cmd):
            steps = 0
            for _ in range(n):
                try:
                    self.go_home()  # its dump teaches the reader
                except Guard as e:
                    print(f"  learning stopped: {e}", flush=True)
                    break
                t = (self.d.media() or {}).get("title")
                self.d.sh(f"cmd media_session dispatch {cmd}")
                time.sleep(1.5)
                if (self.d.media() or {}).get("title") == t:
                    break  # the queue's start or end
                steps += 1
            return steps

        back = walk("previous") if back else 0
        fwd = walk("next")
        self.go_home()
        for _ in range(max(0, fwd - back)):
            self.d.sh("cmd media_session dispatch previous")
            time.sleep(0.8)
        learned = {k: len(v) for k, v in self.d.screen.titles.items()}
        variants = {k: len(v) for k, v in self.d.screen.variants.items()}
        print(f"screen reader: variants {variants}, page glyphs {sorted(self.d.screen.refs)}, titles {learned} "
              f"(queue: {back} back, {fwd} on), closest two titles differ by {self.d.screen.separation()} px", flush=True)
        sep = self.d.screen.separation()
        if sep is not None and sep < 3 * SAME_TEXT:
            sys.exit(f"the screen reader can't tell two titles apart well enough ({sep} px: {self.d.screen.closest}): not starting")

    def note_playing(self):
        """Right before a kill: the song playing now (the one before the action may have ended on its own
        meanwhile, e.g. after a Play near a song's end); a kill leaves no session to read afterwards."""
        m = self.d.media()
        if m and m["title"]:
            self.last_title = m["title"]

    def kill_am(self):
        self.go_home()
        self.note_playing()
        self.d.sh(f"am kill {self.d.app}")
        return "am kill"

    def kill_hard(self):
        """Emulator only: the process dies without onDestroy (a low-memory kill or a crash)."""
        self.go_home()
        pid = self.d.pid()
        if not pid:
            return "kill -9 (no process)"
        self.note_playing()
        self.d.sh(f"su 0 kill -9 {pid}")
        # The sticky service may bring the process back: give it its usual start time.
        time.sleep(3)
        return "kill -9"

    def continue_(self):
        if self.a.phone:
            raise Guard("Continue is emulator only")
        node = os.path.expanduser("~/clearplay-rig/node/current/bin/node")
        tool = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "e2e", "pretend_desktop.mjs")
        ids = self.a.continue_ids
        k = self.rng.randrange(len(ids) - 3)
        env = dict(os.environ, ND=self.a.continue_nd, RULES=os.path.expanduser(self.a.continue_rules))
        r = subprocess.run([node, tool, "save", json.dumps({"ids": ids[k:k + 4], "index": 0, "position": 1000})],
                           env=env, capture_output=True, text=True, timeout=30)
        if r.returncode != 0:
            raise Guard(f"pretend desktop: {r.stderr.strip().splitlines()[-1:]}")
        self.open_app()
        end = time.time() + 10
        while time.time() < end:
            nodes = self.d.dump()
            c = next((n for n in nodes if n["text"] == "Continue" or n["desc"] == "Continue"), None)
            if c:
                self.d.tap("app", *c["center"], nodes=nodes, allow_bar=True)  # emulator only (pretend desktop)
                time.sleep(2)
                self.go_home()
                return "continue (queue from the pretend desktop)"
            time.sleep(1)
        self.go_home()
        return "continue: no offer (app front, back)"

    def slow_covers(self):
        self.slow = not self.slow
        rules = [f"getCoverArt:delay={self.a.cover_delay}"] if self.slow else []
        req = urllib.request.Request(self.a.proxy + "/__fault/rules", data=json.dumps(rules).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=10).read()
        return f"slow covers {'on' if self.slow else 'off'}"

    def screen_off_on(self):
        self.go_home()
        self.d.sh("input keyevent KEYCODE_SLEEP")
        time.sleep(self.rng.uniform(1.5, 6))
        self.d.sh("input keyevent KEYCODE_WAKEUP")
        time.sleep(0.8)
        self.d.sh("wm dismiss-keyguard")
        time.sleep(1.2)
        return "screen off, on"

    def sources(self):
        s = [
            (self.widget_button, 24), (self.media_key, 10), (self.app_button, 12), (self.seek, 8),
            (self.song_end, 5), (self.queue_edit, 7), (self.front_back, 6), (self.notification, 8),
            (self.kill_am, 3),
        ]
        if not self.a.phone:
            s += [(self.kill_hard, 3), (self.screen_off_on, 5)]
            if self.a.proxy:
                s.append((self.slow_covers, 2))
            if self.a.continue_ids:
                s.append((self.continue_, 3))
        return s

    # ------------------------------------------------------------------ checking

    @staticmethod
    def same_title(widget, player):
        if widget is None or player is None:
            return widget == player
        # media_session's description is cut at the first comma.
        return widget == player or widget.startswith(player + ",")

    def read(self):
        """(player, widgets) with the player unchanged across the widget read (else read again)."""
        for _ in range(4):
            m1 = self.d.media()
            nodes = self.d.dump()
            m2 = self.d.media()
            k1 = (m1 or {}).get("title"), (m1 or {}).get("playing")
            k2 = (m2 or {}).get("title"), (m2 or {}).get("playing")
            if k1 == k2 and self.d.on_page(nodes):
                return m2, self.d.widgets(nodes)
            if not self.d.on_page(nodes):
                self.go_home()
            time.sleep(0.6)
        raise Guard("the player kept changing or the page wasn't showing")

    def wrong(self, m, ws):
        if m is not None and m["title"]:
            self.last_title = m["title"]
        want_title = m["title"] if m and m["title"] else self.last_title
        want_play = bool(m and m["playing"])
        bad = {}
        for kind, w in ws.items():
            problems = []
            if w["playing"] is None:
                problems.append("no play button")
            elif w["playing"] != want_play:
                problems.append(f"shows {'Pause' if w['playing'] else 'Play'}")
            if w["title"] is not None and want_title is not None and not self.same_title(w["title"], want_title):
                problems.append(f"title {w['title']!r}")
            if problems:
                bad[kind] = problems
        if len(ws) != len(self.d.page["hosts"]):
            bad["page"] = [f"{len(ws)} widgets read"]
        return bad, {"title": want_title, "playing": want_play}

    def trace_window(self, t_dev_ms):
        """The app's widget trace around [t_dev_ms] (device wall clock), or its logcat tag."""
        if self.debuggable:
            out = self.d.sh(f"run-as {self.d.app} cat files/widget-trace.txt 2>/dev/null")
            lines = []
            for ln in out.splitlines():
                m = re.match(r"^(\d{13})\b", ln)
                if m and t_dev_ms - 20_000 <= int(m.group(1)) <= t_dev_ms + 6_000:
                    lines.append(ln)
            if lines or out.strip():
                return lines
        out = self.d.adb("logcat", "-d", "-v", "epoch", "-s", f"{TRACE_TAG}:*", "RimelightWidget:*", check=False)
        return out.splitlines()[-300:]

    def resolve(self, kind, v, title, mask):
        """The screen reader learned [title] in layout [v] of [kind]: earlier reads of it are judged now."""
        from screen import text_differ
        keep = []
        for p in self.pending:
            if p["kind"] == kind and p["v"] is v and text_differ(p["mask"], mask) <= SAME_TEXT:
                self.resolved += 1
                if not self.same_title(title, p["want"]):
                    self.mismatches += 1
                    rec = {"k": p["k"], "action": p["action"], "late": True, "kind": kind, "widget_title": title,
                           "want": p["want"], "mismatch": {kind: [f"title {title!r} (judged when learned later)"]}}
                    self.mlog.write(json.dumps(rec) + "\n")
                    self.mlog.flush()
                    print(f"  MISMATCH {p['k']} {p['action']}: {kind} showed {title!r}, want {p['want']!r} (judged later)", flush=True)
            else:
                keep.append(p)
        self.pending = keep

    def check(self, k, what, t0):
        time.sleep(SETTLE_S)
        m, ws = self.read()
        bad, want = self.wrong(m, ws)
        for kind, v, mask in self.d.screen.last_unknown:
            if ws.get(kind, {}).get("unverified"):
                self.unverified += 1
                self.pending.append({"k": k, "action": what, "kind": kind, "v": v, "mask": mask, "want": want["title"]})
        rec = {"k": k, "t": round(time.time() - self.start, 1), "action": what, "player": m, "want": want,
               "widgets": {kind: {"title": w["title"], "playing": w["playing"], "how": w.get("how"),
                                  **({"unverified": True} if w.get("unverified") else {})} for kind, w in ws.items()}}
        if bad:
            t_dev = int(self.d.sh("date +%s%3N").strip() or 0)
            time.sleep(RECHECK_S)
            m2, ws2 = self.read()
            bad2, _ = self.wrong(m2, ws2)
            rec["mismatch"] = bad
            rec["after_3s"] = "stuck" if bad2 else "late (right 3 s later)"
            rec["trace"] = self.trace_window(t_dev)
            self.mismatches += 1
            self.mlog.write(json.dumps(rec) + "\n")
            self.mlog.flush()
            print(f"  MISMATCH {k} {what}: {bad} ({rec['after_3s']})", flush=True)
        self.log.write(json.dumps({x: rec[x] for x in rec if x != "trace"}) + "\n")
        self.log.flush()
        return not bad

    # ------------------------------------------------------------------ the run

    def preflight(self):
        if self.a.phone:
            v = self.d.sh("cmd media_session volume --stream 3 --get")
            if not re.search(r"volume is 0\b", v):
                sys.exit(f"media volume isn't 0 ({v.strip().splitlines()[-1] if v.strip() else '?'}): not starting")
        if self.d.top() not in (self.d.app, self.d.home_package()):
            sys.exit(f"top is {self.d.top()}: not starting")

    def run(self):
        self.preflight()
        self.start = time.time()
        if self.a.start.startswith("search:"):
            self.learn_albums()
        self.start_music()  # the run's own queue (--start), whatever played before
        # The media card's place and the screen reader are learned from dumps, which come only while
        # paused (1.6.6's Large widget ticks while playing): pause once for both, then play on.
        was = bool((self.d.media() or {}).get("playing"))
        self.go_home(verify=False)
        if was:
            self.d.sh("cmd media_session dispatch pause")
            time.sleep(1.5)
        if not self.a.phone:
            self.calibrate_card()
        self.learn_queue()
        if was:
            self.d.sh("cmd media_session dispatch play")
            time.sleep(1.5)
        sources = self.sources()
        fns = [f for f, w in sources for _ in range(w)]
        done = skipped = 0
        k = 0
        while done < self.a.actions:
            k += 1
            try:
                self.ensure_queue()
                m0 = self.d.media()
                if m0 and m0["title"]:
                    self.last_title = m0["title"]  # what plays before the action (a kill leaves no session)
                f = self.rng.choice(fns)
                t0 = time.time()
                what = f()
            except Guard as e:
                skipped += 1
                self.log.write(json.dumps({"k": k, "skipped": str(e)}) + "\n")
                print(f"  skip {k}: {e}", flush=True)
                if skipped > max(50, self.a.actions // 5):
                    print("too many skipped steps: stopping", flush=True)
                    break
                try:
                    if self.d.top() in (self.d.app, self.d.home_package()):
                        self.go_home()
                except Guard:
                    pass
                continue
            try:
                self.check(k, what, t0)
            except Guard as e:
                skipped += 1
                self.log.write(json.dumps({"k": k, "action": what, "check_skipped": str(e)}) + "\n")
                continue
            done += 1
            src = what.split(" ")[0]
            self.counts[src] = self.counts.get(src, 0) + 1
            if done % 25 == 0:
                print(f"{done} actions, {self.mismatches} mismatches, {skipped} skipped, {time.time() - self.start:.0f} s", flush=True)
        if self.slow:
            self.slow_covers()
        summary = {"actions": done, "mismatches": self.mismatches, "skipped": skipped, "sources": self.counts,
                   "screen_reads": self.d.screen_reads, "unknown_title_reads": self.unverified,
                   "judged_later": self.resolved, "unverified_titles": len(self.pending),
                   "titles_learned": {k: len(v) for k, v in self.d.screen.titles.items()},
                   "title_separation_px": self.d.screen.separation(),
                   "seconds": round(time.time() - self.start), "app": self.d.app, "serial": self.d.serial,
                   "version": re.findall(r"versionName=(\S+)", self.d.sh(f"dumpsys package {self.d.app} | grep -m1 versionName"))}
        with open(os.path.join(self.a.out, "summary.json"), "w") as f:
            json.dump(summary, f, indent=1)
        print(json.dumps(summary))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cmd", choices=["place", "run", "remove"])
    p.add_argument("--serial", required=True)
    p.add_argument("--app", default="com.tonihk00.clearplay.debug")
    p.add_argument("--label", help="the app's entry in the widget picker (place)")
    p.add_argument("--out", required=True)
    p.add_argument("--actions", type=int, default=1000)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--start", default="shuffle", help="how to start music: shuffle | search:<album>|<album>…")
    p.add_argument("--start-match", default=None, help="regex: a song not matching it starts the run's music again (e.g. after a refill)")
    p.add_argument("--phone", action="store_true")
    p.add_argument("--learn", type=int, default=None, help="songs the screen reader's learning walk covers each way (default 200 on a phone, 30 else)")
    p.add_argument("--proxy", default=None, help="fault proxy (emulator): slow covers")
    p.add_argument("--cover-delay", type=int, default=8000)
    p.add_argument("--continue-ids", default=None, help="comma-separated song ids for the pretend desktop's queues")
    p.add_argument("--continue-nd", default="http://127.0.0.1:4545")
    p.add_argument("--continue-rules", default="~/clearplay-rig/desktop-rules/queue-handoff-v0.6.2.ts")
    a = p.parse_args()
    if a.phone and (a.proxy or a.continue_ids):
        sys.exit("--proxy and --continue are emulator only")
    a.continue_ids = a.continue_ids.split(",") if a.continue_ids else None
    os.makedirs(a.out, exist_ok=True)
    d = Dev(a.serial, a.app, phone=a.phone)
    if a.cmd == "place":
        if d.top() != d.home_package():
            d.sh("input keyevent KEYCODE_HOME") if d.top() == a.app else sys.exit(f"top is {d.top()}")
            time.sleep(1.5)
        placed = place.place_all(d, a.label)
        d.save_page(os.path.join(a.out, "page.json"))
        print({v: list(k) for k, v in placed.items()})
    elif a.cmd == "remove":
        d.load_page(os.path.join(a.out, "page.json"))
        place.remove_all(d)
        print("removed")
    else:
        Soak(a).run()


if __name__ == "__main__":
    main()
