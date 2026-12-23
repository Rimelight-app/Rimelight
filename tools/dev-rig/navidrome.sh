#!/bin/bash
# Starts the rig's Navidrome if it is not already answering.
RIG="${RIG:-/tmp/rimelight-rig}"
PING="http://127.0.0.1:4533/rest/ping?u=admin&p=test1234&v=1.16.1&c=rig"
if ! curl -s -o /dev/null "$PING"; then
  # On its own: a script that waits for this one's output must not wait for the
  # server, too, and stopping that script must not stop the server.
  (cd "$RIG/nd" && setsid nohup ./navidrome --configfile navidrome.toml < /dev/null > nd.log 2>&1 &) > /dev/null 2>&1
  for i in $(seq 1 20); do sleep 1; curl -s -o /dev/null "$PING" && break; done
fi
echo navidrome up
