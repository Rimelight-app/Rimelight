#!/bin/bash
# Sets up a local test rig: Navidrome (NAVIDROME=old|new, see get-navidrome.sh; new
# without it) with a generated library (4 albums,
# 29 tracks, covers, .lrc lyrics; plus rig-only albums: hi-res test signals,
# a two-artist album, the gapless tone albums) and the Playwright driver.
# Usage: RIG=/tmp/rimelight-rig tools/dev-rig/setup.sh     (admin / test1234 on 127.0.0.1:4533)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
RIG="${RIG:-/tmp/rimelight-rig}"
mkdir -p "$RIG/nd/data" "$RIG/music" "$RIG/shots"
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
if [ -z "$(ls -A "$RIG/music")" ]; then
  pip install -q --break-system-packages pillow mutagen >/dev/null 2>&1 || true
  python3 "$HERE/make_library.py" "$RIG/music"
fi
# Gapless tone albums (added to rigs made before they existed).
python3 "$HERE/make_library.py" "$RIG/music" --tones
(cd "$HERE" && npm install --silent --no-audit --no-fund)
"$HERE/navidrome.sh"
curl -s "http://127.0.0.1:4533/rest/startScan?u=admin&p=test1234&v=1.16.1&c=rig" >/dev/null
echo "rig ready in $RIG"
