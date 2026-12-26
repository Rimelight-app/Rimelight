"""Drives the fake-Auto app (this folder) on an emulator and checks what Rimelight answered.

Usage (from android/):
  ANDROID_SERIAL=emulator-5554 python3 tools/autotest/run_auto.py <check> [...]
Checks: full, denied, library [albums artists] (totals, default 5009 2005), covers, recent, offline, signedout, coldstart, error <song id>,
        queuetitle [album], playlist <name> [play], radio [album artist] (1.6.5: Start radio rows; debug app, reads its settings), homewatch [down_at up_at seconds] (needs the fault proxy),
        raw <scenario> [key=value ...]  (prints the JSON lines only)
Env: APP (Rimelight package, default com.tonihk00.clearplay.debug), PROXY (fault proxy on the
host, default http://127.0.0.1:4534). Always targets ANDROID_SERIAL: never a phone by accident.
"""
import json, os, shlex, subprocess, sys, time, urllib.request

SERIAL = os.environ.get("ANDROID_SERIAL") or sys.exit("Set ANDROID_SERIAL to the emulator (e.g. emulator-5554).")
ADB = os.path.expanduser("~/android-sdk/platform-tools/adb")
APP = os.environ.get("APP", "com.tonihk00.clearplay.debug")
PROXY = os.environ.get("PROXY", "http://127.0.0.1:4534")
ALLOWED = "com.tonihk00.clearplay.autotest"
DENIED = "com.tonihk00.clearplay.autotest.denied"
RESULTS = []


def adb(*args, check=True, timeout=120):
    r = subprocess.run([ADB, "-s", SERIAL, *args], capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.strip()}")
    return r.stdout


def scenario(name, pkg=ALLOWED, timeout=420, **extras):
    """Runs one scenario of the fake-Auto app; returns its JSON lines."""
    path = f"/sdcard/Android/data/{pkg}/files/autotest.jsonl"
    adb("shell", "am", "force-stop", pkg, check=False)
    adb("shell", "rm", "-f", path, check=False)
    cmd = ["shell", "am", "start", "-n", f"{pkg}/com.tonihk00.clearplay.autotest.AutoTestActivity",
           "--es", "scenario", name, "--es", "target", APP]
    for k, v in extras.items():
        cmd += ["--es", k, shlex.quote(str(v))]  # adb shell joins and re-splits at spaces
    adb(*cmd)
    end = time.time() + timeout
    lines = []
    while time.time() < end:
        raw = adb("shell", "cat", path, check=False)
        lines = [json.loads(l) for l in raw.splitlines() if l.strip().startswith("{")]
        if any(l["step"] == "done" for l in lines):
            break
        time.sleep(1)
    return lines


def step(lines, name, n=0):
    found = [l for l in lines if l["step"] == name]
    return found[n] if len(found) > n else {}


def check(what, ok, detail=""):
    RESULTS.append((what, bool(ok)))
    print(f"{'PASS' if ok else 'FAIL'}  {what}  {detail}")


def proxy(path, body=None):
    req = urllib.request.Request(PROXY + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"}, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r) if r.headers.get("Content-Type", "").startswith("application/json") else r.read()


def app_pss():
    out = adb("shell", "dumpsys", "meminfo", APP, check=False)
    for line in out.splitlines():
        if line.strip().startswith("TOTAL PSS:") or line.strip().startswith("TOTAL:"):
            return int(line.split()[2] if line.strip().startswith("TOTAL PSS:") else line.split()[1])
    return -1


# ---------------------------------------------------------------------- checks

def full():
    L = scenario("full")
    c = step(L, "connect")
    check("connects", c.get("ok"), f"{c.get('ms')} ms, root {c.get('root')}, search {c.get('searchSupported')}")
    root = step(L, "root")
    ids = [i["id"] for i in root.get("items", [])]
    check("4 browsable tabs", ids == ["tab/home", "tab/library", "tab/playlists", "tab/downloads"]
          and all(i["browsable"] and i["icon"].startswith("android.resource://") for i in root["items"]), ids)
    for t in [l for l in L if l["step"] == "tab"]:
        check(f"tab {t['parent']}", t["ok"], f"{t['count']} rows, {t['ms']} ms: {[i['title'] for i in t['items']][:6]}")
    home = [l for l in L if l["step"] == "tab" and l["parent"] == "tab/home"][0]
    check("Home rows", [i["title"] for i in home["items"]][-4:] == ["Shuffle library", "Recently added", "Recently played", "Most played"])
    for name in ("home-list", "albums-az", "artists-az", "artist", "favourites", "playlist"):
        s = step(L, name)
        check(name, s.get("ok"), f"{s.get('count')} rows in {s.get('ms')} ms; first {[i['title'] for i in s.get('items', [])][:3]}")
    pl = step(L, "playlist")
    shown = pl.get("count", 0) - (1 if (pl.get("last") or {}).get("title", "").startswith("Showing") else 0)
    check("10 000-song playlist: first songs, at most 500, ends with 'Showing N of 10000' when cut", 0 < shown <= 500 and
          (shown == 500 or pl["last"]["title"] == f"Showing {shown} of 10000"), f"{shown} songs shown; last row {(pl.get('last') or {}).get('title')}")
    alb = step(L, "albums-az")
    check("covers are content:// of the provider", all((i["icon"] or "").startswith((f"content://{APP}.covers/300/", "android.resource://")) for i in alb.get("items", [])))
    p3 = step(L, "play-third")
    songs = step(L, "album-songs").get("songIds", [])
    now = p3.get("now", {})
    alb = step(L, "album")
    last = (alb.get("last") or {}).get("title", "")
    total = int(last.split(" of ")[1]) if last.startswith("Showing") else len(songs)
    check("third song of the album plays, queue = the whole album, index 2", p3.get("ok") and now.get("index") == 2 and now.get("queueSize") == total,
          f"now {now.get('title')} index {now.get('index')} of {now.get('queueSize')} (album {total} songs, {last or 'all shown'}), state {now.get('state')}")
    check("queue items keep the song id", now.get("queueIds", [None])[:3] == [s for s in songs[:3]], now.get("queueIds"))
    check("now-playing artwork is content://", str(now.get("art", "")).startswith(f"content://{APP}.covers/"), now.get("art"))
    se = step(L, "search")
    groups = []
    for i in se.get("items", []):
        if not groups or groups[-1] != i["group"]:
            groups.append(i["group"])
    check("search groups contiguous", groups == [g for g in ["Songs", "Albums", "Artists"] if g in groups], f"{se.get('count')} results in {se.get('ms')} ms, groups {groups}")
    ps = step(L, "play-search-song")
    psn = ps.get("now", {})
    check("search song plays its album from that song", ps.get("ok") and psn.get("queueSize", 0) > 1,
          f"{psn.get('title')} ({psn.get('album')}) index {psn.get('index')} of {psn.get('queueSize')}")
    for v in ("voice-graduation", "voice-empty", "voice-nonsense"):
        s = step(L, v)
        print(f"INFO  {v}: before {s.get('before')} now {s.get('now', {}).get('title')} ({s.get('now', {}).get('album')}, {s.get('now', {}).get('queueSize')} songs) errors {s.get('errors')}")
    nons = step(L, "voice-nonsense")
    check("nonsense voice query → Couldn't find", any("Couldn't find" in e for e in nons.get("errors", [])), nons.get("errors"))
    tr = step(L, "transport")
    check("pause / play work", tr.get("paused") and tr.get("played"))
    cov = step(L, "covers").get("results", [])
    cov = [r for r in cov if r["uri"].startswith("content://")]
    check("covers readable as JPEG", cov and all(r.get("ok") and r.get("jpeg") for r in cov), cov)
    return L


def denied():
    L = scenario("denied", pkg=DENIED, timeout=200)
    c = step(L, "connect")
    check("denied: still connects (not rejected)", c.get("ok"), c.get("root"))
    r = step(L, "root")
    check("denied: no library (children refused)", (not r.get("ok")) or r.get("count", 0) <= 0, r)
    a = step(L, "album")
    check("denied: lib/albums refused", (not a.get("ok")) or a.get("count", 0) <= 0)
    check("denied: no search", step(L, "search-denied").get("count", -1) <= 0)
    t = step(L, "transport-denied")
    print(f"INFO  denied transport: play worked {t.get('playWorked')}, pause worked {t.get('pauseWorked')}, actions {t.get('actions')}, before {t.get('before')}, after {t.get('after')}")
    return L


def library(albums="5009", artists="2005"):
    """Albums / Artists A–Z: flat when they fit, else letter folders; every folder arrives uncut
    (as many rows as its row promised) and the leaves add up to the library ([albums] / [artists])."""
    pss0 = app_pss()
    L = scenario("library", timeout=900)
    pss1 = app_pss()
    for name, list_name, total in (("albums-az", "albums", int(albums)), ("artists-az", "artists", int(artists))):
        s = step(L, name)
        first = [i["title"] for i in s.get("items", [])]
        letters = bool(s.get("items")) and all("/letter/" in i["id"] for i in s["items"])
        print(f"INFO  {name}: {s.get('count')} rows in {s.get('ms')} ms ({'letter folders' if letters else 'flat'}); first {first}")
        c = next((l for l in L if l["step"] == "crawl" and l["list"] == list_name), {})
        folders = [l for l in L if l["step"] == "folder" and l["list"] == list_name]
        check(f"{list_name}: every list arrives", s.get("ok") and folders and all(f["ok"] for f in folders), f"{len(folders)} lists")
        check(f"{list_name}: no folder cut (each holds what its row says)", c.get("cut") == 0, f"cut {c.get('cut')}")
        check(f"{list_name}: no 'Showing N of M' row", c.get("showing") == 0, f"showing {c.get('showing')}")
        check(f"{list_name}: every one reachable, once ({total})", c.get("leaves") == total and c.get("unique") == total,
              f"{c.get('leaves')} rows, {c.get('unique')} unique, {c.get('lists')} lists, largest {c.get('largest')}, crawl {c.get('ms')} ms")
        for f in folders:
            if f.get("title"):
                print(f"      {f['title']:<14} {f['count']:>4} rows, {f['leaves']:>4} {list_name} inside" + (f" (its row says {f['promised']})" if f.get("promised") is not None else ""))
    print(f"INFO  app PSS before {pss0} kB, after {pss1} kB")
    return L, pss0, pss1


def covers(uris):
    L = scenario("covers", uris=" ".join(uris))
    return step(L, "covers").get("results", [])


def recent():
    L = scenario("recent")
    s = step(L, "recent")
    check("recent root", step(L, "connect").get("root") == "recent" and s.get("ok"), s.get("items"))
    return L


def offline():
    L = scenario("offline", timeout=300)
    home = step(L, "home")
    check("offline: Home starts with Can't reach", home.get("items") and home["items"][0]["title"].startswith("Can't reach"), [i["title"] for i in home.get("items", [])])
    dl = step(L, "downloads")
    check("offline: Downloads listed", dl.get("ok") and dl.get("count", 0) > 0, [i["title"] for i in dl.get("items", [])])
    pd = step(L, "play-download")
    check("offline: a download plays", pd.get("ok"), pd.get("now"))
    return L


def signedout():
    L = scenario("signedout", timeout=120)
    rc = step(L, "root-children")
    st = step(L, "signedout-state")
    check("signed out: children refused", not rc.get("ok") or rc.get("count", 0) <= 0, rc.get("count"))
    check("signed out: STATE_ERROR (7) with the message", st.get("state") == 7 and st.get("message") == "Open Rimelight on your phone to sign in", st)
    return L


def queuetitle(album=""):
    L = scenario("queuetitle", timeout=200, **({"album": album} if album else {}))
    a, sh = step(L, "qt-album"), step(L, "qt-shuffle")
    check("queue title: an album's name", a.get("title") and a.get("title") == a.get("album"), a)
    check("queue title: Shuffle library", sh.get("title") == "Shuffle library", sh.get("title"))
    return L


def playlist(name, play=""):
    """The car's playlists: [name] is listed and opens; with play its first song plays and the queue is called [name]."""
    L = scenario("playlist", timeout=120, list=name, **({"play": play} if play else {}))
    check(f"playlists: {name} is listed", name in step(L, "pl-lists").get("titles", []), step(L, "pl-lists").get("titles"))
    if play:
        check("queue title: the playlist's name", step(L, "pl-now").get("now", {}).get("queueTitle") == name, step(L, "pl-now").get("now"))
    return L


def homewatch(down_at="20", up_at="90", seconds="150"):
    """Home stays open (subscribed) while the server (the fault proxy) goes down and comes back:
    Home must be sent again once per change, without being reopened. Needs the app signed in
    through the fault proxy."""
    import threading
    out = {}
    t = threading.Thread(target=lambda: out.update(L=scenario("homewatch", timeout=int(seconds) + 60, seconds=seconds)))
    t0 = time.time(); t.start()
    try:
        time.sleep(int(down_at)); proxy("/__fault/rules", ["*:down"]); print(f"server down at {time.time() - t0:.0f} s")
        time.sleep(int(up_at) - int(down_at)); proxy("/__fault/clear", {}); print(f"server up at {time.time() - t0:.0f} s")
    finally:
        t.join()
        proxy("/__fault/clear", {})
    L = out.get("L", [])
    ups = [l for l in L if l["step"] == "home-update"]
    reach = [bool(u["titles"]) and str(u["titles"][0]).startswith("Can't reach") for u in ups]
    for u in ups:
        print("  home", u["n"], u["t"], u["titles"][:3])
    check("Home refresh: online, then Can't reach, then online again (3 lists, once per change)",
          reach == [False, True, False], reach)
    return L


def similar_music_on():
    """The app's own setting (its settings file, read through run-as: debug builds only)."""
    raw = subprocess.run([ADB, "-s", SERIAL, "exec-out", "run-as", APP, "cat", "files/datastore/settings.preferences_pb"],
                         capture_output=True, timeout=30).stdout
    i = raw.find(b"similar_music")
    # The entry's value follows the key: field 2 (Value), whose field 1 is the boolean.
    return i >= 0 and raw[i + len(b"similar_music"):i + len(b"similar_music") + 4].endswith(b"\x08\x01")


def radio(album="Neon Tides", artist="Mira Vale"):
    """1.6.5 §4: "Start radio" on an album (under Shuffle) and an artist (first row); each plays a
    "Radio: <name>" queue and turns similar music on. Needs the app signed in and the server reachable."""
    L = scenario("radio", timeout=240, album=album, artist=artist)
    ra, rr = step(L, "radio-album-rows"), step(L, "radio-artist-rows")
    a, r = step(L, "radio-album"), step(L, "radio-artist")
    rows = [x.get("id", "") for x in ra.get("rows", [])]
    check("radio: album row under Shuffle", ra.get("radioAt") == 1 and rows[:1] and "shuffle" in rows[0] and rows[1].startswith("radio-album/"), rows)
    check("radio: album plays a Radio queue", a.get("ok") and a.get("title") == f"Radio: {album}", (a.get("title"), a.get("queue", [])[:3]))
    check("radio: artist row first", rr.get("radioAt") == 0 and [x.get("id", "") for x in rr.get("rows", [])][:1][0].startswith("radio-artist/"), rr.get("rows", [])[:2])
    check("radio: artist plays a Radio queue", r.get("ok") and r.get("title") == f"Radio: {artist}", (r.get("title"), r.get("queue", [])[:3]))
    check("radio: similar music is on", similar_music_on())
    return L


def coldstart():
    adb("shell", "am", "force-stop", APP)
    time.sleep(2)
    L = scenario("coldstart", timeout=120)
    c, r, h, t = step(L, "connect"), step(L, "root"), step(L, "home"), step(L, "coldstart")
    check("cold start: root returns", c.get("ok") and r.get("ok"), f"connect {c.get('ms')} ms, root list {r.get('ms')} ms")
    check("cold start: children within 6 s", h.get("ok") and t.get("totalMs", 99999) <= 6000, f"home {h.get('ms')} ms, total {t.get('totalMs')} ms")
    return L


if __name__ == "__main__":
    args = sys.argv[1:] or ["full"]
    what = args[0]
    if what == "raw":
        extras = dict(a.split("=", 1) for a in args[2:])
        pkg = extras.pop("pkg", ALLOWED)
        for l in scenario(args[1], pkg=pkg, **extras):
            print(json.dumps(l, ensure_ascii=False))
        sys.exit(0)
    globals()[what](*args[1:])
    failed = [w for w, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} passed")
    sys.exit(1 if failed else 0)
