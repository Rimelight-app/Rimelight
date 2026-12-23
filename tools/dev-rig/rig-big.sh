#!/bin/bash
# The big test library (about 50 000 songs) on a Navidrome of its own, ready
# to measure: writes the music once, scans it, waits until it is done.
# Usage: RIG=/tmp/rimelight-big tools/dev-rig/rig-big.sh     (admin / test1234)
# Stop another rig's Navidrome first: both answer on 127.0.0.1:4533.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export RIG="${RIG:-/tmp/rimelight-big}"
ND_VER=0.64.2
mkdir -p "$RIG/nd/data" "$RIG/music" "$RIG/local" "$RIG/shots"
if [ ! -x "$RIG/nd/navidrome" ]; then
  curl -fsSL "https://github.com/navidrome/navidrome/releases/download/v${ND_VER}/navidrome_${ND_VER}_linux_amd64.tar.gz" | tar xz -C "$RIG/nd"
fi
cat > "$RIG/nd/navidrome.toml" <<TOML
MusicFolder = "$RIG/music"
DataFolder = "$RIG/nd/data"
Address = "127.0.0.1"
Port = 4533
LogLevel = "warn"
EnableInsightsCollector = false
DevAutoCreateAdminPassword = "test1234"
Scanner.Schedule = "0"
TOML
[ -n "$(ls -A "$RIG/music")" ] || python3 "$HERE/make_big_library.py" "$RIG/music" "$RIG/local"
# Detached completely, so a caller that waits for our output doesn't hang.
setsid nohup "$HERE/navidrome.sh" </dev/null >/dev/null 2>&1 &
api() { curl -s -m 10 "http://127.0.0.1:4533/rest/$1?u=admin&p=test1234&v=1.16.1&c=rig&f=json"; }
for _ in $(seq 1 60); do api ping | grep -q '"ok"' && break; sleep 1; done
if ! api getScanStatus | grep -q '"count":50543'; then
  api startScan >/dev/null
  sleep 3
  while api getScanStatus | grep -q '"scanning":true'; do sleep 3; done
fi
api getScanStatus | grep -o '"count":[0-9]*'
