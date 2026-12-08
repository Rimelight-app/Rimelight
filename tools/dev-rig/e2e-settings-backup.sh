#!/bin/bash
# Settings backup and restore in the built app (pnpm electron:build first).
# Usage: tools/dev-rig/e2e-settings-backup.sh
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE" && SIZE="${SIZE:-1440x900}" perf/xrun.sh node e2e-settings-backup.mjs "$@" 2>&1 | grep -E "^(PASS|FAIL)|passed,|Error"
