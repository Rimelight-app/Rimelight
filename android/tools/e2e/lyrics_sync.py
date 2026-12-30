"""1.6.6 §1.6 on an emulator: a downloaded song's saved lyrics follow the server.

Needs the big rig (tools/dev-rig) with its fault proxy on 4534, the app signed in to
http://10.0.2.2:4534, and the rig's own "Lyrics Test" album (3 songs, FLAC) whose lyrics tags this
script changes with mutagen through a helper (--tag CMD: `CMD N TEXT|--none`, then a rig scan).
Never point it at a real library.

  ANDROID_SERIAL=emulator-5554 python3 lyrics_sync.py --app com.tonihk00.clearplay.debug \
      --tag 'python3 ~/rimelight-1.6.6/scripts/lyr_tag.py' --out DIR

Steps (each prints PASS/FAIL; 1.6.5 is expected to fail B, C and F; 1.6.6 B2):
  A  download the album: song 3 has no lyrics on the server ("No lyrics", nothing saved); 1 and 2 saved
  B  a synced lyrics tag added to song 3 (rig copy), rescan, play it online → shown and saved
  B2 (1.6.7) its text changed, rescan, play THE SAME song again with nothing in between → the new text
     shows and is saved (1.6.6 kept the old: the lyrics were asked for once per song id)
  C  its text changed, rescan, play online → the new text replaces the old
  D  the server unreachable (fault proxy: every request dropped) → offline, play the download: still there
  E  online again, both lyrics calls fail (HTTP 500) → the saved copy stays (not rewritten, not deleted)
  F  song 2's lyrics removed on the server, play it online → its saved copy is deleted
  G  song 1 unchanged, play it online → its saved file isn't rewritten
"""
import argparse, json, os, subprocess, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui  # noqa: E402

assert ui.SERIAL.startswith("emulator-"), "emulators only"
ap = argparse.ArgumentParser()
ap.add_argument("--app", default="com.tonihk00.clearplay.debug")
ap.add_argument("--tag", required=True)
ap.add_argument("--nd", default="http://127.0.0.1:4545")
ap.add_argument("--proxy", default="http://127.0.0.1:4534")
ap.add_argument("--out", default="/tmp/lyrics-sync")
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
APP = a.app
results = []


def nd(ep, **q):
    import hashlib, secrets, urllib.parse
    salt = secrets.token_hex(6)
    tok = hashlib.md5((os.environ.get("ND_PW", "test1234") + salt).encode()).hexdigest()
    qs = urllib.parse.urlencode({"u": "admin", "t": tok, "s": salt, "v": "1.16.1", "c": "rl-lyrics-e2e", "f": "json", **q})
    return json.load(urllib.request.urlopen(f"{a.nd}/rest/{ep}?{qs}", timeout=20))["subsonic-response"]


def scan():
    nd("startScan")
    time.sleep(2)
    for _ in range(60):
        if not nd("getScanStatus")["scanStatus"]["scanning"]:
            return
        time.sleep(2)
    raise RuntimeError("scan didn't finish")


def tag(n, text):
    subprocess.run(f"{a.tag} {n} {'--none' if text is None else repr(text)}", shell=True, check=True, capture_output=True)


def proxy(rules):
    req = urllib.request.Request(f"{a.proxy}/__fault/" + ("rules" if rules else "clear"), method="POST",
                                 data=json.dumps(rules).encode() if rules else b"")
    urllib.request.urlopen(req, timeout=5).read()


def on_phone(command):
    """In the app's own folder, by a shell there: it knows the files' names (since 1.8.2 <id>~<server and id>.json)."""
    return ui.adb("shell", f"run-as {APP} sh -c '{command} 2>/dev/null'", check=False).strip()


def saved(sid):
    out = on_phone(f"cat files/lyrics/{sid}*.json")
    return json.loads(out) if out.startswith("{") else None


def mtime(sid):
    out = on_phone(f"stat -c %Y files/lyrics/{sid}*.json")
    return int(out) if out.isdigit() else None


def words(l):
    return None if l is None else [x["text"] for x in l["lines"]]


def check(step, ok, detail):
    results.append({"step": step, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + step + ": " + json.dumps(detail, ensure_ascii=False), flush=True)


def until(f, timeout=25):
    end = time.time() + timeout
    while time.time() < end:
        v = f()
        if v:
            return v
        time.sleep(1)
    return f()


def open_album():
    ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity >/dev/null")
    time.sleep(2)
    ui.tap("Search", exact=True)
    time.sleep(1)
    n = ui.find("Search", exact=False)
    field = [x for x in ui.dump() if x["text"] in ("", "Search") and x["clickable"] and x["bounds"][1] < 600]
    ui.tap_xy(*(field[0]["center"] if field else n["center"]))
    time.sleep(0.6)
    ui.type_text("Lyrics Test")
    time.sleep(2.5)
    # The album tile (below the search field, which shows the same text).
    nodes = ui.dump()
    field_bottom = max([n["bounds"][3] for n in nodes if n["text"] == "Lyrics Test" and n["bounds"][1] < 500] or [500])
    album = [n for n in nodes if n["text"] == "Lyrics Test" and n["bounds"][1] > field_bottom]
    if not album:
        raise RuntimeError("no Lyrics Test album in the results: " + json.dumps(ui.texts(nodes)[:40]))
    ui.tap_xy(*album[0]["center"])
    ui.wait("Lyrics 1", exact=True)
    ui.wait("ownload", timeout=10)  # "Download" or "Remove download"


def song_ids():
    al = nd("search3", query="Lyrics Test", albumCount=1, songCount=0, artistCount=0)["searchResult3"]["album"][0]
    return [s["id"] for s in nd("getAlbum", id=al["id"])["album"]["song"]]


def play(title):
    ui.tap(title, exact=True)
    end = time.time() + 15
    while time.time() < end:
        st = ui.media_state(APP)
        if st and (st.get("title") or "").startswith(title):
            return True
        time.sleep(0.5)
    return False


def download_album():
    n = ui.find("Download", exact=True) or ui.find("Download")
    if not n:
        more = ui.find("More") or ui.find("More options")
        if more:
            ui.tap_xy(*more["center"]); time.sleep(1)
            n = ui.find("Download")
    if not n:
        ui.screenshot(os.path.join(a.out, "no-download.png"))
        raise RuntimeError("no Download button: " + json.dumps(ui.texts()[:60]))
    ui.tap_xy(*n["center"])


def remove_all_downloads():
    ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity >/dev/null")
    time.sleep(2)
    ui.settings("Remove all downloads")
    try:
        n = ui.scroll_to("Remove all downloads", exact=True)
    except TimeoutError:
        # The row shows only while something is downloaded (a fresh install: nothing to remove).
        if ui.scroll_to("Storage used", exact=True, up=True) and any(t.startswith("0 songs ") for t in ui.texts()):
            for _ in range(6):
                ui.swipe(ui.sx(540), ui.sy(700), ui.sx(540), ui.sy(1800), 200)
            return
        raise
    ui.tap_xy(*n["center"])
    time.sleep(1)
    if ui.find("Remove all downloads?"):
        ui.tap("Remove", exact=True)
        time.sleep(2)
    for _ in range(6):
        ui.swipe(ui.sx(540), ui.sy(700), ui.sx(540), ui.sy(1800), 200)


def downloaded(ids):
    out = ui.adb("shell", f"run-as {APP} ls files 2>/dev/null", check=False)
    return out


# ------------------------------------------------------------------------------ setup
proxy([])
tag(1, "Old words one\nSecond old line"); tag(2, "Words that will vanish"); tag(3, None); scan()
ids = song_ids()
s1, s2, s3 = ids[:3]
ui.shell(f"am force-stop {APP}")
remove_all_downloads()
for sid in ids:
    on_phone(f"rm -f files/lyrics/{sid}*.json")
V1 = "[00:01.00]First synced line\n[00:05.00]Second synced line"
V2 = "[00:01.00]Changed first line\n[00:05.00]Changed second line"
V1B = "[00:01.00]Replayed first line\n[00:05.00]Replayed second line"

# ------------------------------------------------------------------------------ A
open_album()
download_album()
until(lambda: saved(s1) and saved(s2), 60)
time.sleep(4)
check("A download: lyrics saved, none for the song without", words(saved(s1)) == ["Old words one", "Second old line"]
      and words(saved(s2)) == ["Words that will vanish"] and saved(s3) is None,
      {"s1": words(saved(s1)), "s2": words(saved(s2)), "s3": words(saved(s3))})

# ------------------------------------------------------------------------------ B, C
tag(3, V1); scan()
play("Lyrics 3")
until(lambda: words(saved(s3)) == ["First synced line", "Second synced line"], 15)
ui.screenshot(os.path.join(a.out, "B-played.png"))
check("B added on the server: shown and saved", words(saved(s3)) == ["First synced line", "Second synced line"]
      and all(x.get("timeMs") is not None for x in (saved(s3) or {"lines": [{}]})["lines"]), {"s3": saved(s3)})
# B2: the same song started again, nothing else in between (1.6.7 §2).
tag(3, V1B); scan()
play("Lyrics 3")
until(lambda: words(saved(s3)) == ["Replayed first line", "Replayed second line"], 15)
ui.screenshot(os.path.join(a.out, "B2-replayed.png"))
check("B2 the same song played again: the server's new text is shown and saved",
      words(saved(s3)) == ["Replayed first line", "Replayed second line"], {"s3": words(saved(s3))})
tag(3, V2); scan()
play("Lyrics 2"); time.sleep(2)
play("Lyrics 3")
until(lambda: words(saved(s3)) == ["Changed first line", "Changed second line"], 15)
check("C changed on the server: the new text replaces the old", words(saved(s3)) == ["Changed first line", "Changed second line"], {"s3": words(saved(s3))})

# ------------------------------------------------------------------------------ D
proxy(["*:down"])
ui.shell(f"am force-stop {APP}")
ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity >/dev/null")
time.sleep(12)
ui.screenshot(os.path.join(a.out, "D-offline-home.png"))
open_album()
play("Lyrics 3")
time.sleep(5)
ui.screenshot(os.path.join(a.out, "D-offline-played.png"))
check("D server unreachable: the download's lyrics are still there", words(saved(s3)) == ["Changed first line", "Changed second line"], {"s3": words(saved(s3))})

# ------------------------------------------------------------------------------ E
proxy([])
ui.shell(f"am force-stop {APP}")
ui.shell(f"am start -n {APP}/com.tonihk00.clearplay.MainActivity >/dev/null")
time.sleep(8)
before = mtime(s3)
proxy(["getLyricsBySongId:500", "getLyrics:500"])
tag(3, "Third version, never seen"); scan()
open_album()
play("Lyrics 3")
time.sleep(6)
ui.screenshot(os.path.join(a.out, "E-failed.png"))
check("E lyrics calls fail: the saved copy stays", words(saved(s3)) == ["Changed first line", "Changed second line"] and mtime(s3) == before,
      {"s3": words(saved(s3)), "rewritten": mtime(s3) != before})
proxy([])

# ------------------------------------------------------------------------------ F, G
tag(2, None); scan()
play("Lyrics 2")
until(lambda: saved(s2) is None, 15)
check("F removed on the server: the saved copy is deleted", saved(s2) is None, {"s2": words(saved(s2))})
g0 = mtime(s1)
time.sleep(1.5)
play("Lyrics 1")
time.sleep(6)
check("G same lyrics: the saved file isn't rewritten", mtime(s1) == g0 and words(saved(s1)) == ["Old words one", "Second old line"], {"before": g0, "after": mtime(s1)})

ui.shell(f"cmd media_session dispatch pause", check=False)
json.dump(results, open(os.path.join(a.out, "results.json"), "w"), indent=1)
print(json.dumps({"passed": sum(r["ok"] for r in results), "failed": sum(not r["ok"] for r in results)}))
# Exit non-zero when any case failed, so run_all and CI see it (it used to exit 0 regardless).
sys.exit(1 if any(not r["ok"] for r in results) else 0)
