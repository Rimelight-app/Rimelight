#!/bin/bash
# Settings address fields accept only http(s) (pnpm electron:build first).
# Usage: tools/dev-rig/e2e-address-fields.sh
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE" && SIZE="${SIZE:-1440x900}" perf/xrun.sh node e2e-address-fields.mjs "$@" 2>&1 | grep -E "^(PASS|FAIL)|passed,|Error"
