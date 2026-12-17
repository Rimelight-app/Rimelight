#!/bin/bash
# Runs perf/scenarios.mjs under Xvfb with a screen big enough for the window
# at 150 % (1600×900 CSS px = 2400×1350). Pass settings in the environment:
#   THEMES=glass,liquid-glass SCALES=1,1.5 ONLY=1,2 REPEAT=1 OUT=<file>
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/.." && SIZE=2400x1350 exec "$HERE/xrun.sh" node perf/scenarios.mjs
