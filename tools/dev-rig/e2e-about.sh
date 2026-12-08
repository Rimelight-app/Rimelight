#!/bin/bash
# Settings → About: page, menus, offline, glass check and screenshots.
# Usage: tools/dev-rig/e2e-about.sh [shots dir]   (pnpm electron:build first;
#   OLD_APP=<0.6.6 build dir> also checks a 0.6.6 profile)
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE" && SIZE="${SIZE:-1440x900}" perf/xrun.sh node e2e-about.mjs "$@" 2>&1 | grep -E "^(PASS|FAIL)|passed,|Error"
