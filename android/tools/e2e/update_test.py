"""Update test: the released version is used, then the new one is installed over it (adb install -r) and nothing may be lost:
login, settings, theme, queue and position, downloads with their covers and lyrics, a listen that still waits for the
server, the statistics, a widget, the app icon, a home-screen shortcut. On an EMULATOR only, with the app's real package name.

Usage: ANDROID_SERIAL=emulator-5580 python3 update_test.py <old.apk> <new.apk> <Glass|Liquid Glass> <online|offline> [before|after]
  offline: the new version is installed and started without a connection first.
Env: RIG (http://127.0.0.1:4545, the server as this machine sees it), ND_DEVICE (10.0.2.2:4534, as the device sees it),
     SHOTS (a folder), COVERS (an album with a cover), LYRICS (an album whose first song has lyrics).
Both APKs are signed with the same key. (1.6.1's test, written anew for 1.8.0: the library lives on the phone now.)
"""
import json, os, re, struct, sys, tempfile, time, urllib.parse, urllib.request, zlib
assert os.environ.get("ANDROID_SERIAL", "").startswith("emulator-"), "emulator only"
import ui  # noqa: E402

APP = "com.tonihk00.clearplay"
MAIN = f"{APP}/com.tonihk00.clearplay.MainActivity"
RIG = os.environ.get("RIG", "http://127.0.0.1:4545").rstrip("/")
ND = os.environ.get("ND_DEVICE", "10.0.2.2:4534")
SHOTS = os.environ.get("SHOTS", tempfile.gettempdir())
COVERS, LYRICS = os.environ.get("COVERS", "Widget Test A"), os.environ.get("LYRICS", "Lyrics Test")
STATE = os.path.join(SHOTS, "update-state.json")
ok = bad = 0


def res(good, what, detail=""):
    global ok, bad
    ok += bool(good); bad += not good
    print(f"{'PASS' if good else 'FAIL'}  {what}  {detail if not good else ''}", flush=True)


def call(endpoint, **k):
    q = urllib.parse.urlencode(dict(u="admin", p="test1234", v="1.16.1", c="e2e", f="json", **k))
    return json.loads(urllib.request.urlopen(f"{RIG}/rest/{endpoint}?{q}", timeout=60).read())["subsonic-response"]


def album(name):
    a = next(x for x in call("search3", query=name, albumCount=20, songCount=0, artistCount=0)["searchResult3"]["album"] if x["name"] == name)
    return call("getAlbum", id=a["id"])["album"]


def until(cond, s=20):
    end = time.time() + s
    while time.time() < end:
        v = cond()
        if v:
            return v
        time.sleep(.5)
    return None


def shot(name):
    p = os.path.join(SHOTS, f"update-{name}.png"); ui.screenshot(p); return p


def start():
    ui.shell(f"am start -W -n {MAIN}"); ui.wait("Library", 60, exact=True); time.sleep(3)


def air(on):
    """Without any connection, or with it again. Android 8 has no such command: there the setting and its broadcast, as root."""
    if int(ui.shell("getprop ro.build.version.sdk")) >= 30: ui.shell(f"cmd connectivity airplane-mode {'enable' if on else 'disable'}")
    else: ui.shell(f"settings put global airplane_mode_on {int(on)}; su 0 am broadcast -a android.intent.action.AIRPLANE_MODE --ez state {str(on).lower()}")
    gone = lambda: "Active default network: none" in ui.shell("dumpsys connectivity", check=False)
    if until(lambda: gone() == on, 60) is None: raise RuntimeError(f"the connection is {'gone' if gone() else 'still there'}")
    time.sleep(6 if on else 10)


def press(key):
    """A media key, like a headset's (play, pause, next). Android 8's media_session has no such command, its keyboard has the keys."""
    if int(ui.shell("getprop ro.build.version.sdk")) >= 30: ui.shell(f"cmd media_session dispatch {key}")
    else: ui.key("KEYCODE_MEDIA_" + key.upper())


def bar(key):
    """Next or Pause as [press], on Android 8 with the now playing bar: right after an install its media keys reach nobody (1.7.3 as well)."""
    if int(ui.shell("getprop ro.build.version.sdk")) >= 30: return press(key)
    h = ui.screen_size()[1]; n = [n for n in ui.dump() if n["desc"] == key.capitalize() and n["center"][1] > h * .7]
    ui.tap_xy(*n[-1]["center"])


def widget_button():
    """Taps the widget's Play or Pause on the home screen; False when there is none."""
    ui.key("KEYCODE_HOME"); time.sleep(2)
    for _ in range(4):
        n = [n for n in ui.dump() if n["desc"] in ("Play", "Pause")]
        if n: ui.tap_xy(*n[0]["center"]); return True
        ui.swipe(ui.sx(900), ui.sy(1300), ui.sx(150), ui.sy(1300), 250); time.sleep(1.5)
    return False


def tab(name):
    h = ui.screen_size()[1]
    for _ in range(5):
        n = [n for n in ui.dump() if n["text"] == name and n["center"][1] > h * .85]
        if n:
            ui.tap_xy(*n[-1]["center"]); time.sleep(1.5); return
        ui.key("KEYCODE_BACK"); time.sleep(1)
    raise TimeoutError(f"no tab {name}: {ui.texts()[:30]}")


def reveal(label):
    """Scrolls Settings until [label] is clear of the bars, and returns it."""
    h = ui.screen_size()[1]
    for up in (False, True):
        for _ in range(24):
            n = ui.find(label, exact=True)
            if n and n["bounds"][2] <= n["bounds"][0]: n = None # (Android 8 lists rows that are off the screen, at 0,0.)
            if n and h * .12 < n["center"][1] < h * .68:
                return n
            a, b = (.35, .6) if up or n and n["center"][1] <= h * .12 else (.6, .35)
            # (Slow: a fling can carry the row past the whole band, Android 8.)
            ui.swipe(ui.sx(1000), int(h * a), ui.sx(1000), int(h * b), 1200); time.sleep(.7)
    raise TimeoutError(f"no {label}: {ui.texts()[:30]}")


def choice(title, option=None):
    """The chosen chip of the row [title] (only one row of its options is on screen); [option]: choose it first."""
    ui.settings(title); reveal(title)
    if option:
        reveal(option); ui.tap(option, exact=True); time.sleep(2); reveal(title)
    y = ui.find(title, exact=True)["center"][1]
    nodes = ui.dump(); on = [n for n in nodes if n["checked"] and 0 < n["center"][1] - y < ui.sy(420)]
    if not on: return None
    # (A theme is a picture with its name under it since 1.8.1.)
    n = min(on, key=lambda n: n["center"][1]); x0, y0, x1, y1 = n["bounds"]
    return n["text"] or next((m["text"] for m in nodes if m["text"] and x0 <= m["center"][0] <= x1 and y0 <= m["center"][1] <= y1), None)


def switch(label, on=None):
    ui.settings(label); reveal(label)
    checked, row = ui.switch_state(label)
    if on is not None and checked != on:
        ui.tap_xy(*row["center"]); time.sleep(1); checked, row = ui.switch_state(label)
    return checked


def open_album(name):
    tab("Search")
    field = until(lambda: [n for n in ui.dump() if n["clickable"] and n["bounds"][3] < ui.sy(500) and n["bounds"][2] - n["bounds"][0] > ui.sx(540)])[0]
    ui.tap_xy(*field["center"]); time.sleep(.6)
    if ui.find("Clear", exact=True): ui.tap("Clear", exact=True); time.sleep(.6)
    ui.type_text(name); time.sleep(3)
    # (Below the field, which has the same text; which of them comes first depends on the theme.)
    hits = until(lambda: [n for n in ui.dump() if n["text"] == name and n["bounds"][1] > ui.sy(500)])
    ui.tap_xy(*hits[0]["center"]); ui.wait("ALBUM", 20, exact=True); time.sleep(1.5)


def coloured(png, box):
    """How much of a part of the screen has a colour (the shape shown instead of a cover is grey; the rig's covers are not)."""
    d = open(png, "rb").read(); w, h = struct.unpack(">II", d[16:24]); bpp = {2: 3, 6: 4}[d[25]]
    raw, i = b"", 8
    while i < len(d):
        n, kind = struct.unpack(">I4s", d[i:i + 8])
        if kind == b"IDAT": raw += d[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(raw); stride = w * bpp; prev = bytearray(stride); seen = []
    x0, y0, x1, y1 = box
    for y in range(min(h, y1)):
        f = raw[y * (stride + 1)]; line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        if y >= y0 and y % 4 == 0:
            for x in range(x0, min(w, x1), 4): rgb = line[x * bpp:x * bpp + 3]; seen.append(max(rgb) - min(rgb) > 40)
        prev = line
    return round(sum(seen) / max(1, len(seen)), 2)


def media():
    return ui.media_state(APP) or {}


def installed():
    o = ui.shell(f"dumpsys package {APP}")
    return {k: (re.search(rf"{k}=([^\n]+)", o) or [None, ""])[1].split(" minSdk")[0].strip() for k in ("versionName", "versionCode", "firstInstallTime")}


def icon():
    """The launcher entry that is on."""
    return ui.shell(f"cmd package resolve-activity --brief -c android.intent.category.LAUNCHER {APP}").split()[-1]


def widgets():
    """The app's placed widgets by their ids."""
    o = ui.shell("dumpsys appwidget"); w = o[o.find("Widgets:"):]
    return sorted(int(m[1]) for m in re.finditer(r"\[\d+\] id=(\d+)(.*?)(?=\n  \[\d+\] id=|\nHosts:|\Z)", w, re.S) if f"{APP}/" in m[2])


def pins():
    o = ui.shell("dumpsys shortcut"); i = o.find(f"Package: {APP}  UID"); j = o.find("Package: ", i + 10); b = o[i:j if j > 0 else i + 9000]
    return sorted(m[1] for m in re.finditer(r"ShortcutInfo \{id=([^,]+), flags=0x[0-9a-f]+ \[([^\]]*)\]", b) if "Pin" in m[2] or re.match("D?P", m[2])) # (Android 8 writes only first letters)


def files():
    """What lies in the app's own folder (where the emulator allows root)."""
    o = ui.shell(f"cd /data/data/{APP}/files 2>/dev/null && find . -type f -not -path './datastore/*' | sort; cat scrobbles.json 2>/dev/null", check=False)
    return o


# ---------------------------------------------------------------- the old version

def before(old, theme, how):
    others = [p for p in re.findall(r"package:(\S+)", ui.shell("pm list packages com.tonihk00.clearplay")) if p.removeprefix(APP) in (".rtest", ".debug")]
    if others: raise RuntimeError(f"another Rimelight is installed and would take the media keys: {others}")
    air(False)
    ui.adb("uninstall", APP, check=False); print(ui.adb("install", "-g", old, timeout=300).strip())
    b = {"installed": installed(), "theme": theme, "how": how}
    ui.shell(f"am start -W -n {MAIN}"); time.sleep(5)
    import login
    for _ in range(3):
        try: login.login(ND); break
        except TimeoutError: ui.shell(f"pm clear {APP}"); ui.shell(f"am start -W -n {MAIN}"); time.sleep(4)
    time.sleep(3)
    b["chosen"] = choice("Theme", theme); b["wifi_only"] = switch("Download on Wi-Fi only", True); b["blur"] = choice("Background", "Dim")
    res(b["chosen"] == theme and b["wifi_only"] and b["blur"] == "Dim", "old: settings changed", b)
    ui.settings("App icon"); ui.tap_xy(*reveal("App icon")["center"]); time.sleep(2); n = ui.find("Blue", exact=True) or ui.scroll_to("Blue", exact=True); ui.tap_xy(*n["center"]); ui.tap("Change", exact=True); time.sleep(4)
    b["icon"] = until(lambda: icon() if "Blue" in icon() else None, 10) or icon(); res("Blue" in b["icon"], "old: another app icon", b["icon"])
    ui.shell(f"am start -W -n {b['icon']}"); time.sleep(2)
    if ui.find("Library", exact=True) is None: ui.key("KEYCODE_BACK"); time.sleep(1.5)
    ui.settings("Widget"); ui.tap_xy(*reveal("Widget")["center"]); time.sleep(2); ui.tap_xy(*ui.scroll_to("Add widget", exact=True)["center"]); time.sleep(3)
    for x in ("Add automatically", "ADD AUTOMATICALLY", "Add", "Add to home screen", "ADD"):
        if ui.find(x, exact=True): ui.tap(x, exact=True); break
    b["widgets"] = until(widgets, 10) or []; res(len(b["widgets"]) == 1, "old: a widget is placed", b["widgets"])
    start_icon()
    for name in (COVERS, LYRICS):
        open_album(name); ui.tap("Download", exact=True); ui.wait("Remove download", 180, exact=True); ui.key("KEYCODE_BACK"); time.sleep(1)
    tab("Stats"); time.sleep(8); b["stats"] = [t for t in ui.texts() if re.search(r"\d", t)][:14]; shot("stats-old")
    # Without the server: a listen that has to wait, then the queue as it is left.
    b["plays"] = {s["title"]: s.get("playCount", 0) for s in album(LYRICS)["song"]}
    air(True); start_icon(); open_album_offline(LYRICS)
    ui.tap("Play", exact=True); res(until(lambda: media().get("state") == "PLAYING", 20), "old: a download plays offline", media())
    b["first"] = media()["title"]; time.sleep(30)
    bar("next"); time.sleep(2)
    until(lambda: media().get("title") != b["first"] and media().get("position", 0) > 12_000, 25); bar("pause"); time.sleep(2.5)
    b["queue"] = media(); shot("old"); res(b["queue"]["state"] == "PAUSED" and b["queue"]["title"] != b["first"], "old: left paused in the second song", b["queue"])
    b["files"] = files()
    pin(); b["pins"] = pins(); res(b["pins"], "old: a shortcut is pinned", b["pins"])
    # After a start the player stays away until something plays or resumes; the new version shows the same.
    ui.shell(f"am force-stop {APP}"); time.sleep(1); start_icon(); b["at_start"] = ui.find(b["queue"]["title"], exact=True) is not None
    ui.shell(f"am force-stop {APP}"); time.sleep(1)
    # (The connection stays away until the new version is there: the widget can start the app by itself, which would send it.)
    b["plays_now"] = {s["title"]: s.get("playCount", 0) for s in album(LYRICS)["song"]}
    res(b["plays_now"] == b["plays"], "old: the listen waits, the server doesn't know it", (b["plays"], b["plays_now"]))
    json.dump(b, open(STATE, "w"), indent=1); print(json.dumps({k: v for k, v in b.items() if k != "files"}, indent=1))


def start_icon():
    ui.key("KEYCODE_HOME"); time.sleep(1); ui.shell(f"am start -W -n {icon()}"); ui.wait("Library", 60, exact=True); time.sleep(3)


def open_album_offline(name):
    """1.7.3 shows only what is downloaded without a server, so it is near the top."""
    tab("Library"); ui.tap("Albums", exact=True); time.sleep(1.5)
    ui.tap_xy(*ui.scroll_to(name, exact=True, tries=3)["center"]); ui.wait("ALBUM", 20, exact=True); time.sleep(1.5)


def app_icon():
    """The app's icon in the launcher's list of apps (its label; the widget on the home screen is called the same)."""
    ui.key("KEYCODE_HOME"); time.sleep(1.5); w, h = ui.screen_size()
    if int(ui.shell("getprop ro.build.version.sdk")) >= 31: ui.shell("am start -a android.intent.action.ALL_APPS")
    else: ui.swipe(w // 2, int(h * .78), w // 2, int(h * .2), 250)
    time.sleep(2.5)
    for _ in range(8):
        n = [n for n in ui.dump() if "Rimelight" in (n["text"], n["desc"]) and n["bounds"][2] - n["bounds"][0] < w // 3]
        if n: return n[0]
        ui.swipe(w // 2, int(h * .75), w // 2, int(h * .45), 400); time.sleep(1.2)
    raise TimeoutError(f"no icon: {ui.texts()[:40]}")


def pin(label="Shuffle library"):
    """The app's shortcut onto the home screen, by a long press on its icon."""
    for _ in range(4): # (Android 8 opens the app when the list still moves.)
        x, y = app_icon()["center"]; time.sleep(1)
        ui.swipe(x, y, x, y, 2500); time.sleep(2); nodes = ui.dump(); item = ui.find(label, exact=True, nodes=nodes)
        if item: break
    adds = [n for n in nodes if "Add to home screen" in (n["text"], n["desc"])]
    if adds: ui.tap_xy(*min(adds, key=lambda n: abs(n["center"][1] - item["center"][1]))["center"])
    else: ui.shell(f"input draganddrop {item['center'][0]} {item['center'][1]} {ui.sx(300)} {ui.sy(1400)} 1500")
    time.sleep(3); ui.key("KEYCODE_HOME"); time.sleep(1.5)


# ---------------------------------------------------------------- the new version

def after(new):
    b = json.load(open(STATE)); offline = b["how"] == "offline"
    o = ui.adb("install", "-r", new, timeout=300); res("Success" in o, "installed over the old one", o)
    now = installed(); res(now["firstInstallTime"] == b["installed"]["firstInstallTime"] and now["versionCode"] != b["installed"]["versionCode"], "updated, not installed anew", (b["installed"], now))
    res(icon() == b["icon"], "the app icon stays", (b["icon"], icon())); res(widgets() == b["widgets"], "the widget stays", widgets()); res(pins() == b["pins"], "the pinned shortcut stays", pins())
    if not offline: air(False)
    ui.shell("logcat -c", check=False); start_icon()
    res(ui.find("Connect", exact=True) is None, "still signed in", ui.texts()[:20]); shot("new")
    q = b["queue"]; there = ui.find(q["title"], exact=True) is not None; res(there == b["at_start"], "the player at a start as before", (b["at_start"], ui.texts()[:40]))
    if offline:
        time.sleep(4); open_album(LYRICS)
        ui.key("KEYCODE_BACK"); time.sleep(1)
    # Android 8 forgets who played last when an app is updated, so nobody gets the Play key (the same with 1.7.3 over 1.7.3): there with the widget.
    if int(ui.shell("getprop ro.build.version.sdk")) >= 30: press("play")
    else: widget_button()
    res(until(lambda: media().get("state") == "PLAYING", 25), "it plays on", media())
    s = media(); res(s.get("title") == q["title"] and abs(s["position"] - q["position"]) < 6_000, "same song, same place", (q, s))
    press("pause"); time.sleep(1.5); start_icon()
    # Downloads with their covers and lyrics, without the server.
    if not offline: until(lambda: "listed on this phone" in " ".join(library_line()), 240); air(True); time.sleep(4)
    open_album(COVERS)
    p = shot("cover"); w = ui.screen_size()[0]; n = coloured(p, (w // 3, ui.sy(330), 2 * w // 3, ui.sy(800))); res(n > .3, "a download's cover without the server", n)
    ui.tap("Play", exact=True); res(until(lambda: media().get("state") == "PLAYING", 20), "a download plays without the server", media())
    press("pause"); ui.key("KEYCODE_BACK"); time.sleep(1)
    open_album(LYRICS)
    ui.tap("Play", exact=True); until(lambda: media().get("title") == b["first"], 15)
    mini = [n for n in ui.dump() if n["desc"] == "Pause" and n["center"][1] > ui.sy(1700)]
    ui.tap_xy(ui.sx(400), mini[-1]["center"][1]); time.sleep(2.5); ui.tap("Lyrics", exact=True); time.sleep(2.5)
    lines = [l["value"] for l in call("getLyricsBySongId", id=next(s["id"] for s in album(LYRICS)["song"] if s["title"] == b["first"]))["lyricsList"]["structuredLyrics"][0]["line"]]
    res(ui.find(lines[0]) is not None, "a download's lyrics without the server", (lines, ui.texts()[:30])); shot("lyrics")
    press("pause"); ui.key("KEYCODE_BACK"); time.sleep(1); ui.key("KEYCODE_BACK"); time.sleep(1.5)
    tab("Stats"); time.sleep(4); st = [t for t in ui.texts() if re.search(r"\d", t)][:14]; shot("stats-new")
    res(len(st) > 6, "the statistics are there without the server", st)
    # And with it: the listen arrives once, the library is read.
    air(False); start_icon()
    want = dict(b["plays"]); want[b["first"]] += 1
    got = lambda: {s["title"]: s.get("playCount", 0) for s in album(LYRICS)["song"]}
    until(lambda: got()[b["first"]] > b["plays"][b["first"]], 90); time.sleep(5); g = got()
    # (The songs played above may count as well; the first one waited since the old version.)
    res(g[b["first"]] == want[b["first"]], "the waiting listen arrives, once", (b["plays"], g))
    line = until(lambda: [t for t in library_line() if "listed on this phone" in t], 240); res(line, "the library is read", ui.texts()[:40]); print("     ", line)
    res(choice("Theme") == b["theme"], "the theme stays", choice("Theme")); res(switch("Download on Wi-Fi only") is True, "a switch stays"); res(choice("Background") == b["blur"], "a choice stays")
    shot("settings")
    air(True); time.sleep(3); tab("Library"); ui.tap("Songs", exact=True); time.sleep(2); shot("grey")
    res(ui.find("Shuffle library") is not None and len([n for n in ui.dump() if n["desc"] == "More"]) > 4, "the whole library shows without the server", ui.texts()[:40]); air(False)
    # Home screen: the widget's button and the shortcut work.
    n = widget_button(); res(n and until(lambda: media().get("state") == "PLAYING", 25), "the widget plays", media()); shot("widget"); press("pause"); time.sleep(1)
    ui.key("KEYCODE_HOME"); time.sleep(1.5); s = None
    for _ in range(4):
        s = ui.find("Shuffle library", exact=True)
        if s: break
        ui.swipe(ui.sx(900), ui.sy(1300), ui.sx(150), ui.sy(1300), 250); time.sleep(1.5)
    old = media().get("title")
    if s: ui.tap_xy(*s["center"])
    res(s and until(lambda: media().get("state") == "PLAYING" and media().get("title") != old, 40), "the shortcut plays", media()); press("pause")
    crash = ui.adb("logcat", "-d", "-b", "crash"); res(APP not in crash or "FATAL" not in crash, "no crash", crash[-500:])


def library_line():
    try: ui.settings("Reload library"); reveal("Reload library"); return ui.texts()
    except TimeoutError: return []


if __name__ == "__main__":
    old, new, theme, how = sys.argv[1:5]; phase = sys.argv[5] if len(sys.argv) > 5 else ""
    for name, step in (("before", lambda: before(old, theme, how)), ("after", lambda: after(new))):
        if phase in ("", name):
            print(f"-- {name}: {theme}, {how}", flush=True)
            try: step()
            except Exception as e:
                import traceback; traceback.print_exc()
                res(False, f"{name} broke off", repr(e)[:500]); shot(f"broke-{name}"); air(False); break
    print(f"ALL {ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
