#!/bin/bash
# The big test library (about 50 000 songs) on a Navidrome of its own, ready
# to measure: writes the music once, scans it, waits until it is done.
# Usage: RIG=/tmp/rimelight-big tools/dev-rig/rig-big.sh     (admin / test1234)
# Stop another rig's Navidrome first: both answer on 127.0.0.1:4533.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export RIG="${RIG:-/tmp/rimelight-big}"
mkdir -p "$RIG/nd/data" "$RIG/music" "$RIG/local" "$RIG/shots"
"$HERE/get-navidrome.sh" "$RIG/nd"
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
api() { curl -s -m 10 "http://127.0.0.1:4533/rest/$1?u=admin&p=test1234&v=1.16.1&c=rig&f=json"; }
up() { api ping | grep -q '"ok"'; }
for _ in 1 2; do
  # Detached completely, so a caller that waits for our output doesn't hang.
  setsid nohup "$HERE/navidrome.sh" </dev/null >/dev/null 2>&1 &
  for _ in $(seq 1 60); do up && break 2; sleep 1; done
  # Once, on GitHub, it wasn't there after a minute (0.8.2): what does it say?
  echo "Navidrome does not answer:"; pgrep -ax navidrome || echo "it is not running"
  tail -20 "$RIG/nd/nd.log" || true
done
if ! api getScanStatus | grep -q '"count":50543'; then
  api startScan >/dev/null
  sleep 3
  while api getScanStatus | grep -q '"scanning":true'; do sleep 3; done
fi
api getScanStatus | grep -o '"count":[0-9]*'
