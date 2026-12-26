"""1.8.0: playlists are made, filled, edited, renamed and deleted in the app, on an EMULATOR against a throw-away
Navidrome whose music files may go missing. After every step the server is asked what it has.

Usage: ANDROID_SERIAL=emulator-5580 THROWAWAY=1 RIG=http://127.0.0.1:4546 MUSIC=<its music folder> python3 playlists.py [step ...]
Env: APP (default com.tonihk00.clearplay.debug), SHOTS (a folder for pictures), AUTOTEST=1 (the fake car is installed).
The app is signed in to the same server (10.0.2.2:4546, admin/test1234). Steps: made filled edited elsewhere missing
smart offline car long deleted (in this order, each needs those before it only where it says so).
"""
import json, os, re, subprocess, sys, tempfile, time, urllib.parse, urllib.request
assert os.environ.get("ANDROID_SERIAL", "").startswith("emulator-"), "emulator only"
import ui  # noqa: E402

RIG = os.environ["RIG"].rstrip("/")
MUSIC = os.environ["MUSIC"]
assert os.environ.get("THROWAWAY") == "1", "it changes playlists and moves music files: only on a rig made for that (THROWAWAY=1)"
APP = os.environ.get("APP", "com.tonihk00.clearplay.debug")
SHOTS = os.environ.get("SHOTS", tempfile.gettempdir())
ok = bad = 0
NEW, RENAMED = "Road trip", "Night drive"


def res(good, what, detail=""):
    global ok, bad
    ok += bool(good); bad += not good
    print(f"{'PASS' if good else 'FAIL'}  {what}  {detail if not good else ''}", flush=True)


def call(endpoint, extra=(), **k):
    q = list(dict(u="admin", p="test1234", v="1.16.1", c="e2e", f="json", **k).items()) + list(extra)
    return json.loads(urllib.request.urlopen(f"{RIG}/rest/{endpoint}", urllib.parse.urlencode(q).encode(), timeout=30).read())["subsonic-response"]


def lists():
    return {p["name"]: p for p in call("getPlaylists")["playlists"].get("playlist", [])}


def songs(name):
    """The titles of the list called [name] on the server; None: there is none."""
    p = lists().get(name)
    return [s["title"] for s in call("getPlaylist", id=p["id"])["playlist"].get("entry", [])] if p else None


def scan():
    """A scan from its beginning to its end (the status doesn't say "scanning" at once)."""
    status = lambda: call("getScanStatus")["scanStatus"]
    before = status().get("lastScan"); time.sleep(1.1); call("startScan")
    assert until(lambda: not status()["scanning"] and status().get("lastScan") != before, 60), status()


def until(cond, s=12):
    end = time.time() + s
    while time.time() < end:
        if cond():
            return True
        time.sleep(.3)
    return False


def shot(name):
    ui.screenshot(os.path.join(SHOTS, f"playlists-{name}.png"))


def toasts():
    """What the app said (debug builds log it: a toast is gone before the next look at the screen)."""
    return re.findall(r"RimelightToast: (.*)", ui.adb("logcat", "-d", "-s", "RimelightToast:D"))


def said(text, s=10):
    return until(lambda: any(text in t for t in toasts()), s)


def quiet():
    ui.adb("logcat", "-c", check=False)


def exact(label, last=False):
    n = [n for n in ui.dump() if label in (n["text"], n["desc"])]
    if not n:
        raise TimeoutError(f"'{label}' not on screen; saw: {ui.texts()[:40]}")
    ui.tap_xy(*n[-1 if last else 0]["center"]); time.sleep(.8)


def tab(name):
    """One of the Library's tabs, from anywhere."""
    for _ in range(8):
        nodes = ui.dump()
        if ui.find("Shuffle library", nodes=nodes):
            break
        bar = [n for n in nodes if n["text"] == "Library" and n["center"][1] > ui.sy(2050)]
        if bar: ui.tap_xy(*bar[0]["center"])  # (a second tap leaves the page that is open there)
        elif ui.find("Dismiss", nodes=nodes) or ui.find("Cancel", exact=True, nodes=nodes): ui.key("KEYCODE_BACK")
        elif nodes: ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity")
        time.sleep(1.5)
    for _ in range(6):
        n = ui.find(name, exact=True)
        if n and ui.sx(40) < n["center"][0] < ui.sx(1040) and n["center"][1] < ui.sy(600):
            break
        y = (ui.find("Songs", exact=True) or ui.find("Playlists", exact=True))["center"][1]
        ui.swipe(ui.sx(900), y, ui.sx(300), y, 300) if name != "Albums" else ui.swipe(ui.sx(300), y, ui.sx(900), y, 300)
        time.sleep(1)
    ui.tap(name, exact=True); time.sleep(1.5)


def open_list(name):
    tab("Playlists"); ui.tap(name, exact=True); ui.wait("PLAYLIST"); time.sleep(1)


def edit():
    ui.tap("Edit playlist", exact=True); ui.wait("Done", exact=True); time.sleep(.8)


def rows():
    """The titles of the edited rows on screen, from the top (each has its Remove button), and their places."""
    r = [(n["desc"][7:], n) for n in ui.dump() if n["desc"].startswith("Remove ") and n["center"][1] < ui.sy(2080)]  # (not those behind the tab bar)
    return sorted(r, key=lambda x: x[1]["center"][1])


def to_rows():
    """Scrolls until the first rows are at the top of the screen."""
    for _ in range(6):
        r = rows()
        if len(r) >= 5 and r[0][1]["center"][1] < ui.sy(900):
            return r
        ui.swipe(ui.sx(540), ui.sy(1500), ui.sx(540), ui.sy(1000), 500); time.sleep(1)
    return rows()


def drag(y0, y1, hold=0):
    """Holds the row at [y0], moves it to [y1], waits there for [hold] s and lets go."""
    x = ui.sx(400)
    if int(ui.shell("getprop ro.build.version.sdk")) >= 30:
        ui.shell(f"input motionevent DOWN {x} {y0}"); time.sleep(.9)
        for i in range(1, 9):
            ui.shell(f"input motionevent MOVE {x} {y0 + (y1 - y0) * i // 8}")
        time.sleep(.4 + hold)
        shot("held")
        ui.shell(f"input motionevent UP {x} {y1}")
    else:
        ui.shell(f"input draganddrop {x} {y0} {x} {y1} {1500 + hold * 1000}")
    time.sleep(1.2)


def add_from_menu(title, name):
    """The song [title] of the Songs tab into the list [name]."""
    tab("Songs"); n = ui.scroll_to(title, exact=True)
    x, y = n["center"]; ui.swipe(x, y, x, y, 900); ui.wait("Go to album"); time.sleep(.8)
    ui.tap("Add to playlist", exact=True); ui.wait("New playlist", exact=True); time.sleep(.8)
    quiet(); exact(name)


# ---------------------------------------------------------------- steps

def made():
    tab("Playlists"); quiet()
    ui.tap("New playlist", exact=True); ui.wait("Save", exact=True); time.sleep(1.5); shot("new")
    ui.type_text(NEW); time.sleep(1); shot("named"); ui.tap("Save", exact=True)
    res(said(f"Created {NEW}"), "a new playlist: said", toasts())
    res(songs(NEW) == [], "a new playlist: on the server, empty", songs(NEW))
    res(ui.wait(NEW, exact=True), "a new playlist: in the tab"); shot("tab")
    ui.tap(NEW, exact=True); res(ui.wait("No songs yet"), "its page says that it is empty"); shot("empty"); ui.key("KEYCODE_BACK"); time.sleep(1)


def filled():
    all_ = [s["title"] for s in call("search3", query="", songCount=500, albumCount=0, artistCount=0)["searchResult3"]["song"]]
    tab("Songs"); first = next(t for t in ui.texts() if t in all_)
    add_from_menu(first, NEW)
    res(said(f"Added to {NEW}"), "a song: said", toasts()); res(songs(NEW) == [first], "a song: on the server", songs(NEW))
    add_from_menu(first, NEW)
    res(said("It was there already."), "the same song again: said", toasts()); res(songs(NEW) == [first] * 2, "the same song again: on the server", songs(NEW))
    # An album.
    albums = call("getAlbumList2", type="alphabeticalByName", size=100)["albumList2"]["album"]
    album = next(a for a in albums if a["name"] == "Neon Tides"); own = [s["title"] for s in call("getAlbum", id=album["id"])["album"]["song"]]
    tab("Albums"); ui.tap_xy(*ui.scroll_to("Neon Tides", exact=True)["center"]); ui.wait("ALBUM"); time.sleep(1.5); shot("album")
    ui.tap("Add to playlist", exact=True); ui.wait("New playlist", exact=True); time.sleep(1); shot("sheet"); quiet(); exact(NEW)
    res(said(f"Added to {NEW}"), "an album: said", toasts()); res(songs(NEW) == [first] * 2 + own, "an album: on the server", songs(NEW))
    ui.key("KEYCODE_BACK"); time.sleep(1.5)


def edited():
    open_list(NEW); shot("page"); before = songs(NEW); edit(); shot("edit")
    r = to_rows(); shown = [t for t, _ in r]
    res(shown == before[:len(shown)], "edit mode shows the list", (shown, before))
    ui.tap_xy(*r[1][1]["center"]); undo = ui.wait("Undo", 6, exact=True)["center"]
    want = before[:1] + before[2:]
    res(until(lambda: songs(NEW) == want), "removed: the right one of two copies, saved by itself", songs(NEW))
    ui.tap_xy(*undo) # (at once: it stays for five seconds, and a look at the screen takes two)
    res(until(lambda: songs(NEW) == before), "Undo after saving: back on the server", songs(NEW))
    r = to_rows(); ui.tap_xy(*r[0][1]["center"]); time.sleep(.5); shot("removed"); ui.tap("Undo", exact=True)
    res(until(lambda: songs(NEW) == before, 15), "Undo at once", songs(NEW))
    r = to_rows(); drag(r[2][1]["center"][1], r[4][1]["center"][1] + 30)
    want = before[:]; want.insert(4, want.pop(2))
    res(until(lambda: songs(NEW) == want), "dragged two places down", (songs(NEW), want)); shot("dropped")
    # To the last place: the list scrolls by itself at the edge.
    w, h = ui.screen_size(); r = to_rows(); who = r[0][0]
    drag(r[0][1]["center"][1], int(h * .87), hold=4); now = songs(NEW); time.sleep(1.5); now = songs(NEW)
    res(now[-1] == who and sorted(now) == sorted(before), "dragged to the end, the list scrolls by itself", now)
    exact("Done"); time.sleep(1); res(ui.find("Edit playlist", exact=True) is not None and not ui.find("Done", exact=True), "Done leaves edit mode")
    edit(); ui.key("KEYCODE_BACK"); time.sleep(1.2); res(ui.find("Edit playlist", exact=True) is not None, "Back leaves edit mode, not the page")
    ui.key("KEYCODE_BACK"); time.sleep(1.5); res(ui.find("New playlist", exact=True) is not None, "the next Back leaves the page")


def elsewhere():
    """Changed on another device: before editing the new list shows, while editing it wins."""
    open_list(NEW); pid = lists()[NEW]["id"]; ids = [s["id"] for s in call("getPlaylist", id=pid)["playlist"]["entry"]]
    call("createPlaylist", [("songId", i) for i in ids[::-1]], playlistId=pid); now = songs(NEW)
    edit(); time.sleep(1.5); r = to_rows()
    res([t for t, _ in r] == now[:len(r)], "changed before editing: the new list shows", ([t for t, _ in r], now))
    quiet(); ui.tap_xy(*r[0][1]["center"])
    call("createPlaylist", [("songId", i) for i in ids], playlistId=pid); now = songs(NEW)
    res(said("This playlist changed on another device."), "changed while editing: said", toasts())
    time.sleep(1.5); r = to_rows()
    res([t for t, _ in r] == now[:len(r)] and songs(NEW) == now, "changed while editing: the other device's list stands", songs(NEW))
    exact("Done"); ui.key("KEYCODE_BACK"); time.sleep(1)


def missing():
    """A file in the middle goes missing: asked first, and only the right ones go."""
    before = songs(NEW); gone = before[3]
    path = next(os.path.join(d, f) for d, _, fs in os.walk(MUSIC) for f in fs if gone in f and "Neon Tides" in d)
    away = os.path.join(os.path.dirname(MUSIC.rstrip("/")), "away-" + os.path.basename(path)); os.rename(path, away)
    try:
        scan(); left = [t for t in before if t != gone]; n = len(before) - len(left)
        res(songs(NEW) == left and lists()[NEW]["songCount"] == len(before), "the server hides it, but counts it", (songs(NEW), lists()[NEW]))
        ui.shell(f"am force-stop {APP}"); ui.shell(f"am start -W -n {APP}/com.tonihk00.clearplay.MainActivity"); ui.wait("Library", 40); time.sleep(6)
        open_list(NEW); edit(); r = to_rows(); ui.tap_xy(*r[0][1]["center"]); ask = f"{n} song{'s' if n > 1 else ''} in this playlist {'are' if n > 1 else 'is'} missing on your server."
        res(until(lambda: ui.find(ask), 10), "asked before the first removal", ui.texts()); time.sleep(1); shot("missing")
        exact("Cancel"); time.sleep(2.5); res(lists()[NEW]["songCount"] == len(before), "Cancel: nothing is lost", songs(NEW))
        r = to_rows(); ui.tap_xy(*r[1][1]["center"]); time.sleep(1.2); exact("Save"); want = left[:1] + left[2:]
        res(until(lambda: songs(NEW) == want and lists()[NEW]["songCount"] == len(want)), "Save: the right song goes, and the missing one", (songs(NEW), want))
        exact("Done"); ui.key("KEYCODE_BACK"); time.sleep(1)
    finally:
        os.rename(away, path); scan()


def smart():
    f = os.path.join(MUSIC, "Smart one.nsp")
    with open(f, "w") as o:
        o.write('{"name":"Smart one","comment":"","all":[{"gt":{"duration":1}}],"sort":"title","limit":5}')
    try:
        scan(); ui.shell(f"am force-stop {APP}"); ui.shell(f"am start -W -n {APP}/com.tonihk00.clearplay.MainActivity"); ui.wait("Library", 40); time.sleep(6)
        res("Smart one" in lists(), "the server has a smart list", list(lists()))
        open_list("Smart one"); res(ui.find("Edit playlist", exact=True) is None and ui.find("Play", exact=True) is not None, "a smart list has no Edit")
        ui.key("KEYCODE_BACK"); time.sleep(1); tab("Songs")
        n = next(n for n in ui.dump() if n["desc"] == "More"); ui.tap_xy(*n["center"]); ui.wait("Go to album"); time.sleep(.8)
        ui.tap("Add to playlist", exact=True); ui.wait("New playlist", exact=True); time.sleep(.8)
        res(ui.find(NEW, exact=True) is not None and ui.find("Smart one", exact=True) is None, "and isn't offered for adding", ui.texts()); ui.key("KEYCODE_BACK"); time.sleep(1)
    finally:
        os.remove(f); scan()
        p = lists().get("Smart one")
        if p: call("deletePlaylist", id=p["id"])


def offline():
    before = songs(NEW); open_list(NEW); edit(); r = to_rows(); quiet()
    ui.shell("cmd connectivity airplane-mode enable"); time.sleep(.2); ui.tap_xy(*r[0][1]["center"])
    try:
        res(said("Couldn't save the playlist", 25), "the connection goes before it is saved: said", toasts())
        time.sleep(3); res(ui.find("Done", exact=True) is None, "without the server there is no edit mode"); quiet()
        ui.tap("Edit playlist", exact=True); res(said("Editing playlists needs your server."), "a tap on Edit says why", toasts()); shot("offline")
    finally:
        ui.shell("cmd connectivity airplane-mode disable")
    res(songs(NEW) == before, "nothing was half saved", songs(NEW))
    until(lambda: ui.find("Edit playlist", exact=True), 30); time.sleep(12); quiet()
    ui.tap("Edit playlist", exact=True); res(until(lambda: ui.find("Done", exact=True), 10), "back online it can be edited again", toasts())
    if ui.find("Done", exact=True): exact("Done")
    ui.key("KEYCODE_BACK"); time.sleep(1)


def car():
    """The list plays, gets another name, and the car calls the queue and the list so."""
    def auto(*a):
        o = subprocess.run([sys.executable, "-B", os.path.join(os.path.dirname(os.path.abspath(__file__)), "../autotest/run_auto.py"), *a], capture_output=True, text=True, env=dict(os.environ, APP=APP))
        lines = [x for x in o.stdout.splitlines() if x[:4] in ("PASS", "FAIL")]
        for line in lines: res(line.startswith("PASS"), "car: " + line[6:])
        if not lines: res(False, "car: it answers", (o.stdout + o.stderr)[-600:])
    auto("playlist", NEW, "play")
    ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity"); time.sleep(3)
    open_list(NEW); edit(); ui.tap("Rename", exact=True); ui.wait("Save", exact=True); time.sleep(1)
    ui.key("KEYCODE_MOVE_END"); ui.shell("input keyevent " + " ".join(["67"] * len(NEW))); ui.type_text(RENAMED); time.sleep(.6); shot("rename"); ui.tap("Save", exact=True)
    res(until(lambda: RENAMED in lists() and NEW not in lists()), "renamed on the server", list(lists()))
    ui.wait_gone("Cancel", exact=True); res(ui.find(RENAMED, exact=True) is not None, "the page has the new name")
    res(until(lambda: f"queueTitle={RENAMED}" in ui.shell("dumpsys media_session")), "the queue is called like it", re.findall(r"queueTitle=[^,]*", ui.shell("dumpsys media_session")))
    exact("Done"); ui.key("KEYCODE_BACK"); time.sleep(1)
    auto("playlist", RENAMED)
    ui.shell("cmd media_session dispatch pause"); ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity"); time.sleep(2)


def long():
    """1,000 songs: moved over hundreds of places, removed far down."""
    ids = [s["id"] for s in call("search3", query="", songCount=500, albumCount=0, artistCount=0)["searchResult3"]["song"]]
    call("createPlaylist", [("songId", ids[i % len(ids)]) for i in range(1000)], name="Thousand")
    ui.shell(f"am force-stop {APP}"); ui.shell(f"am start -W -n {APP}/com.tonihk00.clearplay.MainActivity"); ui.wait("Library", 40); time.sleep(6)
    open_list("Thousand"); edit(); before = songs("Thousand"); r = to_rows(); w, h = ui.screen_size()
    drag(r[0][1]["center"][1], int(h * .87), hold=12); time.sleep(3); now = songs("Thousand")
    at = next((i for i, (a, b) in enumerate(zip(now, before)) if a != b), 0); who = before[0]
    moved = [i for i in range(len(now)) if now[:i] == before[1:i + 1] and now[i] == who and now[i + 1:] == before[i + 1:]]
    res(moved and moved[-1] > 30, f"dragged {moved[-1] if moved else '?'} places in one go", (at, len(now)))
    for _ in range(8): ui.swipe(ui.sx(400), ui.sy(1700), ui.sx(400), ui.sy(400), 80)
    time.sleep(2.5); r = rows(); mid = r[len(r) // 2]; shot("long"); quiet(); ui.tap_xy(*mid[1]["center"]); time.sleep(3.5); then = songs("Thousand")
    gone = [i for i in range(len(now)) if now[:i] + now[i + 1:] == then]
    res(len(then) == 999 and gone, "removed far down: only that one", (len(then), gone[:2]))
    after = [t for t, _ in rows()]; stay = [t for t, n in r if n is not mid[1]]; res(after[:len(stay)] == stay, "the list stays where it is", (after, stay))
    exact("Done"); ui.key("KEYCODE_BACK"); time.sleep(1); call("deletePlaylist", id=lists()["Thousand"]["id"])


def deleted():
    name = RENAMED if RENAMED in lists() else NEW
    open_list(name); edit(); ui.tap("Delete", exact=True); ui.wait(f"Delete {name}?"); time.sleep(1); shot("delete"); exact("Cancel")
    res(name in lists(), "Cancel deletes nothing"); ui.tap("Delete", exact=True); ui.wait(f"Delete {name}?"); time.sleep(.8); quiet(); exact("Delete", last=True)
    res(said(f"Deleted {name}"), "deleted: said", toasts()); res(name not in lists(), "deleted on the server")
    time.sleep(1.5); res(ui.find("New playlist", exact=True) is not None and ui.find(name, exact=True) is None, "the page closed and the tab doesn't have it"); shot("deleted")


STEPS = [made, filled, edited, elsewhere, missing, smart, offline] + ([car] if os.environ.get("AUTOTEST") else []) + [long, deleted]
if __name__ == "__main__":
    for s in STEPS:
        if sys.argv[1:] and s.__name__ not in sys.argv[1:]:
            continue
        print(f"-- {s.__name__}", flush=True)
        try:
            s()
        except Exception as e:  # the next step starts from the Library again
            res(False, f"{s.__name__} broke off", repr(e)[:400]); shot(f"broke-{s.__name__}")
            ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity")
    crashes = ui.adb("logcat", "-d", "-b", "crash")
    res("FATAL" not in crashes or APP not in crashes, "no crash", crashes[-600:])
    print(f"ALL {ok} passed, {bad} failed")
    sys.exit(1 if bad else 0)
