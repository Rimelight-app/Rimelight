"""Gapless harness (1.6.5 §3), one command per path: plays a test album (make_albums.py, added to
the rig) from song 1 to the end in a DEBUG build with PcmTap on, pulls the tapped PCM and prints
analyse.py's boundary table. Emulator or phone: whatever ANDROID_SERIAL names (it must be set).

Usage (from android/):
  ANDROID_SERIAL=emulator-5554 python3 tools/gapless/run.py <out dir> <path:album> [<path:album> ...] [--lead MS]
Paths:
  original    Wi-Fi and mobile quality Original (format=raw)
  opus | mp3 | aac     converted on the fly at 192 kbit/s in that format
  dl-original | dl-opus   downloaded (Original / 192 Opus), then played (the proxy log must show no stream request)
  slow        Original, with the emulator's network held to ~2 Mbit/s (`adb emu network speed 2000:2000`;
              emulator only) and every song played through (no seeks)
Albums: flac16 flac24 mp3 aac opus mixed ("Gapless FLAC 16-44" ...).
--lead MS: seek to MS before each song's end (default 15000; 0 = play everything through). The
boundary itself always plays through. Needs the fake-Auto app (tools/autotest) installed: it plays
by ID and seeks through the media session, the way a car does.
Env: APP (default com.tonihk00.clearplay.debug), RIG (Navidrome, default http://127.0.0.1:4545,
user admin / RIG_PASS test1234), PROXY (fault proxy, default http://127.0.0.1:4534).
"""
import hashlib, json, os, secrets, subprocess, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import analyse  # noqa: E402

SERIAL = os.environ.get("ANDROID_SERIAL") or sys.exit("Set ANDROID_SERIAL.")
ADB = os.path.expanduser("~/android-sdk/platform-tools/adb")
APP = os.environ.get("APP", "com.tonihk00.clearplay.debug")
RIG = os.environ.get("RIG", "http://127.0.0.1:4545")
RIG_USER, RIG_PASS = os.environ.get("RIG_USER", "admin"), os.environ.get("RIG_PASS", "test1234")
PROXY = os.environ.get("PROXY", "http://127.0.0.1:4534")
AUTOTEST = "com.tonihk00.clearplay.autotest"

ALBUMS = {
    "flac16": ("Gapless FLAC 16-44", ["flac16"] * 4),
    "flac24": ("Gapless FLAC 24-96", ["flac24"] * 4),
    "mp3": ("Gapless MP3", ["mp3"] * 4),
    "aac": ("Gapless AAC", ["aac"] * 4),
    "aacit": ("Gapless AAC iTunes", ["aac"] * 4),
    "opus": ("Gapless Opus", ["opus"] * 4),
    "mixed": ("Gapless Mixed", ["flac16", "flac16", "flac24", "flac24"]),
}
# path → (wifi/mobile bitrate, format, download bitrate)
# (stream cap kbps, format, download cap kbps). The format is the app's StreamFormat name (Opus, Mp3,
# Aac): anything else falls back to Opus.
PATHS = {
    "original": (0, "Opus", 0), "slow": (0, "Opus", 0),
    "opus": (192, "Opus", 0), "mp3": (192, "Mp3", 0), "aac": (192, "Aac", 0),
    "dl-original": (0, "Opus", 0), "dl-opus": (0, "Opus", 192),
}


def adb(*args, check=True, timeout=300, data=None):
    r = subprocess.run([ADB, "-s", SERIAL, *args], capture_output=True, timeout=timeout, input=data)
    if check and r.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.decode(errors='replace').strip()}")
    return r.stdout


def run_as(cmd, **kw):
    return adb("exec-out", "run-as", APP, "sh", "-c", cmd, **kw)


# ------------------------------------------------------------------ the rig (never another server)

def rig(endpoint, **q):
    salt = secrets.token_hex(6)
    q.update(u=RIG_USER, t=hashlib.md5((RIG_PASS + salt).encode()).hexdigest(), s=salt, v="1.16.1", c="gapless", f="json")
    with urllib.request.urlopen(f"{RIG}/rest/{endpoint}?{urllib.parse.urlencode(q)}", timeout=30) as r:
        return json.load(r)["subsonic-response"]


def album_songs(title):
    hits = rig("search3", query=title, albumCount=20, songCount=0, artistCount=0)["searchResult3"].get("album", [])
    album = next(a for a in hits if a["name"] == title)
    songs = sorted(rig("getAlbum", id=album["id"])["album"]["song"], key=lambda s: s.get("track", 0))
    return album["id"], [s["id"] for s in songs]


def proxy(path, body=None):
    req = urllib.request.Request(PROXY + path, data=None if body is None else json.dumps(body).encode(), method="GET" if body is None else "POST")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read() or b"null")


# ------------------------------------------------------------------ the app's settings (DataStore)

def _varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1
        v |= (c & 0x7F) << s; s += 7
        if not c & 0x80:
            return v, i


def _enc_varint(v):
    v &= (1 << 64) - 1
    out = bytearray()
    while True:
        c = v & 0x7F; v >>= 7
        out.append(c | (0x80 if v else 0))
        if not v:
            return bytes(out)


def _fields(b):
    i = 0
    while i < len(b):
        key, i = _varint(b, i)
        f, wt = key >> 3, key & 7
        if wt == 0:
            v, i = _varint(b, i)
        elif wt == 2:
            n, i = _varint(b, i); v = b[i:i + n]; i += n
        elif wt == 5:
            v = b[i:i + 4]; i += 4
        elif wt == 1:
            v = b[i:i + 8]; i += 8
        else:
            raise ValueError(f"wire type {wt}")
        yield f, wt, v


def _ld(f, payload):
    return _enc_varint(f << 3 | 2) + _enc_varint(len(payload)) + payload


def set_prefs(**values):
    """Writes the app's settings DataStore (the app must be stopped): ints, bools and strings."""
    path = "files/datastore/settings.preferences_pb"
    raw = run_as(f"cat {path} 2>/dev/null", check=False)
    entries = {}
    for f, _, entry in _fields(raw):
        if f != 1:
            continue
        k = v = None
        for ef, _, ev in _fields(entry):
            if ef == 1: k = bytes(ev).decode()
            if ef == 2: v = bytes(ev)
        entries[k] = v
    for k, val in values.items():
        if isinstance(val, bool):
            entries[k] = _enc_varint(1 << 3 | 0) + _enc_varint(int(val))
        elif isinstance(val, int):
            entries[k] = _enc_varint(3 << 3 | 0) + _enc_varint(val)
        else:
            entries[k] = _ld(5, str(val).encode())
    out = b"".join(_ld(1, _ld(1, k.encode()) + _ld(2, v)) for k, v in entries.items())
    adb("exec-in", "run-as", APP, "sh", "-c", f"mkdir -p files/datastore && cat > {path}", data=out)


# ------------------------------------------------------------------ one run

def stop_app():
    adb("shell", "am", "force-stop", APP, check=False)
    adb("shell", "am", "force-stop", AUTOTEST, check=False)
    time.sleep(1)


def autotest(scenario, timeout, **extras):
    path = f"/sdcard/Android/data/{AUTOTEST}/files/autotest.jsonl"
    adb("shell", "rm", "-f", path, check=False)
    cmd = ["shell", "am", "start", "-n", f"{AUTOTEST}/.AutoTestActivity", "--es", "scenario", scenario, "--es", "target", APP]
    for k, v in extras.items():
        cmd += ["--es", k, str(v)]
    adb(*cmd)
    end, lines = time.time() + timeout, []
    while time.time() < end:
        raw = adb("shell", "cat", path, check=False).decode(errors="replace")
        lines = [json.loads(l) for l in raw.splitlines() if l.strip().startswith("{")]
        if any(l["step"] == "done" for l in lines):
            break
        time.sleep(2)
    return lines


def wipe_downloads():
    stop_app()
    run_as("rm -rf files/downloads databases/exoplayer_internal.db*", check=False)


def download(title, songs):
    """Opens the album in the app and taps its Download button; waits for every song."""
    sys.path.insert(0, os.path.join(HERE, "..", "e2e"))
    os.environ.setdefault("ANDROID_SERIAL", SERIAL)
    import ui, widget_skip  # noqa: E402
    widget_skip.APP = APP
    widget_skip.open_app()
    widget_skip.search_tab(title)
    hits = [n for n in ui.dump() if n["text"] == title and n["center"][1] > 600]
    ui.tap_xy(*hits[0]["center"]); time.sleep(3)
    ui.tap("Download", exact=True)
    t0 = time.time()
    while time.time() - t0 < 600:
        # Done when the album page no longer shows "Downloading…".
        nodes = ui.dump()
        if not any("Downloading" in n["text"] for n in nodes) and time.time() - t0 > 10:
            break
        time.sleep(3)
    time.sleep(3)
    adb("shell", "input", "keyevent", "KEYCODE_HOME")


def one(out, path, album, lead):
    title, kinds = ALBUMS[album]
    album_id, songs = album_songs(title)
    wifi, fmt, dl = PATHS[path]
    name = f"{path}-{album}"
    d = os.path.join(out, name)
    os.makedirs(d, exist_ok=True)
    print(f"== {name}: {title} ({album_id})", flush=True)
    stop_app()
    set_prefs(wifi_bitrate=wifi, mobile_bitrate=wifi, format=fmt, download_bitrate=dl, download_wifi_only=False,
              similar_music=False, playback_source="Downloads" if path.startswith("dl-") else "Auto")  # else the queue goes on after the album and the end never comes
    if path.startswith("dl-"):
        wipe_downloads()
        set_prefs(wifi_bitrate=wifi, mobile_bitrate=wifi, format=fmt, download_bitrate=dl, download_wifi_only=False,
              similar_music=False, playback_source="Downloads" if path.startswith("dl-") else "Auto")  # else the queue goes on after the album and the end never comes
        download(title, songs)
        stop_app()
    run_as("rm -rf files/pcmtap && mkdir -p files/pcmtap && touch files/pcmtap/on")
    if path == "slow":
        adb("emu", "network", "speed", "2000:2000")
        lead = 0
    proxy("/__fault/log/reset", {})
    t0 = time.time()
    try:
        lines = autotest("gapless", timeout=30 * 60, album=album_id, songs=",".join(songs), lead=lead)
    finally:
        if path == "slow":
            adb("emu", "network", "speed", "full", check=False)
    secs = round(time.time() - t0)
    stop_app()
    run_as("rm -f files/pcmtap/on")
    log = proxy("/__fault/log")
    streams = log.get("requests", {}).get("stream", 0)
    for f in run_as("ls files/pcmtap").decode().split():
        if f.endswith(".raw"):
            with open(os.path.join(d, f), "wb") as fh:
                fh.write(run_as(f"cat files/pcmtap/{f}", timeout=600))
    with open(os.path.join(d, "autotest.jsonl"), "w") as fh:
        fh.write("\n".join(json.dumps(l) for l in lines) + "\n")
    rows = analyse.analyse(analyse.load_taps(d), kinds)
    end = next((l for l in lines if l["step"] == "gapless-end"), {})
    info = {"path": path, "album": album, "seconds": secs, "ended": end.get("ended"), "errors": end.get("errors"),
            "stream_requests": streams, "taps": sorted(f for f in os.listdir(d) if f.endswith(".raw")), "boundaries": rows}
    with open(os.path.join(d, "result.json"), "w") as fh:
        json.dump(info, fh, indent=1)
    if path.startswith("dl-") and streams:
        info["warning"] = f"{streams} stream requests: not played from the downloads"
    print(analyse.table(rows, f"{name}: {secs} s, taps {info['taps']}, stream requests {streams}, ended {info['ended']}"), flush=True)
    if info.get("warning"):
        print("WARNING " + info["warning"], flush=True)
    return info


def main():
    args = sys.argv[1:]
    lead = 15000
    if "--lead" in args:
        i = args.index("--lead"); lead = int(args[i + 1]); del args[i:i + 2]
    out, runs = args[0], args[1:]
    os.makedirs(out, exist_ok=True)
    results = []
    for r in runs:
        path, album = r.split(":")
        results.append(one(out, path, album, lead))
    with open(os.path.join(out, "summary.json"), "w") as fh:
        json.dump(results, fh, indent=1)


if __name__ == "__main__":
    main()
