"""1.6.5 §1: does the home-screen widget follow a skip made on the widget after a song was started
INSIDE the app? Fake launcher: the autotest app's WidgetHostActivity, which logs every redraw it
gets ("draw id=<id> t=<elapsedRealtime> texts=title|artist..."), so each change of the widget's
text is seen exactly (no screen polling). Next to it, `dumpsys media_session` every ~0.4 s.

One run: open the app, start a song (album / playlist / Songs list / search), optionally pause in
the app, go "home" (the fake launcher), wait, tap Next on the Wide widget, touch nothing for
[WATCH] s. Fails when the widget's last title isn't the session's, or it showed the new song and
then an older one.

Usage: ANDROID_SERIAL=emulator-5554 APP=com.tonihk00.clearplay.debug python3 widget_skip.py <out.jsonl> [quick|smoke|fresh|cold|slowcover|playlist|songs|search]
slowcover: a slow server for covers (the fault proxy, PROXY, delays every getCoverArt by COVER_DELAY_MS,
default 20000) and the app's cover cache emptied before each run (the app is stopped first), so the
started album's cover isn't on the phone yet; album, skip at once and after 5 s, playing and paused.
Needs: the app signed in to a rig with the "Widget Test A/B" albums and the "Widget Mix" playlist
(~/rimelight-1.6.5/rig-state.md), `appwidget grantbind --package com.tonihk00.clearplay.autotest`,
and the IME disabled (typing).
"""
import json, os, re, sys, threading, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui

APP = os.environ.get("APP", "com.tonihk00.clearplay.debug")
HOST = "com.tonihk00.clearplay.autotest"
ACT = f"{APP}/com.tonihk00.clearplay.MainActivity"
WATCH = float(os.environ.get("WATCH", "10"))
TAG = "RimelightWidgetHost"
PROXY = os.environ.get("PROXY", "http://127.0.0.1:4534")
COVER_DELAY_MS = int(os.environ.get("COVER_DELAY_MS", "20000"))


def proxy_rules(rules):
    req = urllib.request.Request(PROXY + "/__fault/rules", data=json.dumps(rules).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=10).read()


def slow_covers():
    """No cover of the app on the phone, and the server slow to send covers."""
    ui.shell(f"am force-stop {APP}")
    ui.shell(f"run-as {APP} rm -rf cache/covers", check=False)
    proxy_rules([f"getCoverArt:delay={COVER_DELAY_MS}"])


def now_ms():
    return int(float(ui.shell("cat /proc/uptime").split()[0]) * 1000)


def logcat():
    return ui.adb("logcat", "-d", "-v", "raw", "-s", f"{TAG}:I", check=False)


def place_widgets():
    ui.adb("logcat", "-c", check=False)
    ui.shell(f"am start -S -n {HOST}/.WidgetHostActivity --es pkg {APP} --es bg dark")
    time.sleep(5)
    ids = dict(re.findall(r"bind RimelightWidget(\w+) id=(\d+) ok=true", logcat()))
    assert "Wide" in ids, f"widgets not bound: {ids} (grantbind?)"
    return {k: int(v) for k, v in ids.items()}


def go_home():
    """Brings the fake launcher's existing window back (no new instance: that would re-place the widgets)."""
    ui.shell(f"am start -n {HOST}/.WidgetHostActivity -f 0x10020000")


def draws(wid, since):
    out = []
    for m in re.finditer(r"draw id=(\d+) t=(\d+) texts=(.*)", logcat()):
        if int(m.group(1)) == wid and int(m.group(2)) >= since:
            texts = m.group(3).split("|")
            out.append((int(m.group(2)), texts[0] if texts and texts[0] else None))
    return out


def open_app():
    ui.shell(f"am start -n {ACT}")
    ui.wait("Search", timeout=20, exact=True)
    time.sleep(1)


def search_tab(query):
    for _ in range(4):
        nodes = ui.dump()
        tab = [n for n in nodes if n["text"] == "Search" and n["center"][1] > 2000]
        if tab:
            ui.tap_xy(*tab[0]["center"])
            time.sleep(1.2)
        nodes = ui.dump()
        if ui.find("Clear", exact=True, nodes=nodes):
            ui.tap_xy(*ui.find("Clear", exact=True, nodes=nodes)["center"]); time.sleep(0.6)
            nodes = ui.dump()
        f = ui.find("Songs, albums, artists", exact=True, nodes=nodes)
        if f:
            ui.tap_xy(*f["center"]); time.sleep(0.6)
            ui.type_text(query); time.sleep(2.5)
            return
        ui.key("KEYCODE_BACK"); time.sleep(1)
    raise TimeoutError("search field not found")


def library_root():
    for _ in range(5):
        nodes = ui.dump()
        tab = [n for n in nodes if n["text"] == "Library" and n["center"][1] > 2000]
        if tab:
            ui.tap_xy(*tab[0]["center"]); time.sleep(1.2)
        if ui.find("Shuffle library", exact=True) and ui.find("Playlists", exact=True):
            return
        ui.key("KEYCODE_BACK"); time.sleep(1)
    raise TimeoutError("library root not reached")


def tap_song(title):
    n = ui.scroll_to(title, exact=True)
    # A row: tap its title (the row plays from it).
    ui.tap_xy(*n["center"])


def start(source, k):
    """Starts a song inside the app; returns its title."""
    if source == "album":
        album = "Widget Test A" if k % 2 == 0 else "Widget Test B"
        search_tab(album)
        hits = [n for n in ui.dump() if n["text"] == album and n["center"][1] > 600]
        ui.tap_xy(*hits[0]["center"]); time.sleep(2.5)
        title = f"Widget {album[-1]}{(k % 6) + 1}"
        tap_song(title)
        return title
    if source == "search":
        title = f"Widget {'B' if k % 2 == 0 else 'A'}{(k % 7) + 2}"
        search_tab(title)
        # Below the search field (which shows the typed text too).
        hits = [n for n in ui.dump() if n["text"] == title and n["center"][1] > 420]
        ui.tap_xy(*hits[0]["center"])
        return title
    if source == "playlist":
        library_root()
        ui.tap("Playlists", exact=True); time.sleep(2)
        # The rig has ~200 playlists; "Widget Mix" is near the end.
        ui.tap_xy(*ui.scroll_to("Widget Mix", exact=True, tries=120)["center"]); time.sleep(2.5)
        title = f"Widget {'A' if k % 2 == 0 else 'B'}{(k % 5) + 3}"
        tap_song(title)
        return title
    if source == "songs":
        library_root()
        ui.tap("Songs", exact=True); time.sleep(3)
        rows = [n for n in ui.dump() if n["text"] in ("Injected Comment", "Normal Comment")]
        row = rows[k % len(rows)]
        ui.tap_xy(*row["center"])
        return row["text"]
    raise ValueError(source)


def wait_session(pred, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        s = ui.media_state(APP)
        if s and pred(s):
            return s
        time.sleep(0.4)
    return ui.media_state(APP)


def run(source, delay, paused, k, wid, slow=False):
    if slow:
        slow_covers()
    open_app()
    title = start(source, k)
    s = wait_session(lambda s: s["title"] == title and s["state"] == "PLAYING")
    if paused:
        p = ui.find("Pause", exact=True)
        if p and p["center"][1] > 1500:
            ui.tap_xy(*p["center"])
        else:
            ui.shell("cmd media_session dispatch pause")
        s = wait_session(lambda s: s["state"] == "PAUSED")
    before = s["title"] if s else None
    go_home()
    t_home = now_ms()
    time.sleep(1.0 + delay)
    nodes = ui.dump()
    nxt = [n for n in nodes if n["desc"] == "Next"]
    assert nxt, f"no Next on the widget: {ui.texts(nodes)[:20]}"
    t_tap = now_ms()
    ui.tap_xy(*nxt[0]["center"])  # the first Next is the Wide widget's (Small has none)
    sess = []
    stop = threading.Event()

    def poll():
        while not stop.is_set():
            st = ui.media_state(APP)
            sess.append((now_ms(), st["title"] if st else None, st["state"] if st else None))
            time.sleep(0.3)
    th = threading.Thread(target=poll); th.start()
    time.sleep(WATCH); stop.set(); th.join()
    d = draws(wid, t_home - 2000)
    after = [x for x in d if x[0] >= t_tap]
    last_session = sess[-1][1] if sess else None
    final_widget = (after or [x for x in d if x[0] < t_tap] or [(0, None)])[-1][1]
    first_new = next((t for t, ti in after if ti == last_session), None)
    went_back = first_new is not None and any(ti != last_session for t, ti in after if t > first_new)
    idle_change = [x for x in d if t_home <= x[0] < t_tap]
    ok = final_widget == last_session and last_session != before and not went_back
    rec = {"source": source, "delay": delay, "paused": paused, "k": k, "started": title, "before": before,
           "session_after": last_session, "widget_final": final_widget, "ok": ok, "went_back": went_back,
           "latency_ms": (first_new - t_tap) if first_new else None,
           "draws_after_tap": [(t - t_tap, ti) for t, ti in after],
           "draws_before_tap": [(t - t_tap, ti) for t, ti in idle_change]}
    rec["files"] = files()
    return rec


def files():
    out = {}
    for f in ("widget.json", "queue.json"):
        raw = ui.shell(f"run-as {APP} cat files/{f}", check=False)
        try:
            j = json.loads(raw)
        except Exception:
            out[f] = None
            continue
        if f == "widget.json":
            out[f] = (j.get("song") or {}).get("title")
        else:
            songs = j.get("songs") or []
            i = j.get("index", 0)
            out[f] = songs[i].get("title") if 0 <= i < len(songs) else None
    return out


def plan(kind):
    if kind == "smoke":
        return [("album", 0, False, 0), ("album", 5, True, 1)]
    if kind == "fresh":
        # The widgets placed again before every run: the skip comes while the Glance sessions the
        # launcher's first update started are still open (two writers in 1.6.5's first build).
        return [("album", 0, False, k) for k in range(6)]
    if kind == "cold":
        # Same, with the app's process killed first (as after an update): Glance starts it for the
        # launcher's first update, the run then starts the app.
        return [("album", 0, False, k) for k in range(6)]
    if kind == "slowcover":
        return [("album", d, paused, k) for k, (d, paused) in enumerate([(0, False), (5, False), (0, True), (5, True)] * 2)]
    p = []
    k = 0
    for paused in (False, True):
        for delay in (0, 5, 30):
            for _ in range(5):
                p.append(("album", delay, paused, k)); k += 1
    for src in ("playlist", "songs", "search"):
        for i in range(2):
            p.append((src, 0, False, k)); k += 1
    return p if kind == "quick" else [x for x in p if x[0] == kind]


if __name__ == "__main__":
    out = sys.argv[1]
    kind = sys.argv[2] if len(sys.argv) > 2 else "quick"
    ids = place_widgets()
    wid = ids["Wide"]
    with open(out, "a") as f:
        for source, delay, paused, k in plan(kind):
            try:
                if kind == "cold":
                    pid = ui.shell(f"pidof {APP}", check=False).strip()
                    if pid:
                        ui.shell(f"run-as {APP} kill -9 {pid}", check=False); time.sleep(1)
                if (kind == "fresh" and k > 0) or kind == "cold":
                    wid = place_widgets()["Wide"]
                rec = run(source, delay, paused, k, wid, slow=kind == "slowcover")
                if kind == "slowcover":
                    rec["cover_delay_ms"] = COVER_DELAY_MS
            except Exception as e:  # recorded, the run goes on
                rec = {"source": source, "delay": delay, "paused": paused, "k": k, "error": str(e)[:300], "ok": None}
            finally:
                if kind == "slowcover":
                    proxy_rules([])
            print(json.dumps(rec), flush=True)
            f.write(json.dumps(rec) + "\n")
