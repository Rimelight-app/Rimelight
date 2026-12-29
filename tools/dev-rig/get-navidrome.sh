#!/bin/bash
# Puts Navidrome's program into a folder, unless one is there. The versions
# Rimelight is checked with stand here and nowhere else (0.8.2):
#   old  the oldest one that has to work, new  the newest one.
# Usage: NAVIDROME=old|new|<version> tools/dev-rig/get-navidrome.sh <folder>     (new)
#        tools/dev-rig/get-navidrome.sh --version       only says which one
set -euo pipefail
OLD=0.64.2
NEW=0.66.0
case "${NAVIDROME:-new}" in old) V=$OLD ;; new) V=$NEW ;; *) V=$NAVIDROME ;; esac
if [ "$1" = --version ]; then echo "$V"; exit; fi
mkdir -p "$1" && cd "$1"
[ -e navidrome ] || [ -e navidrome.exe ] && exit
case "$(uname -m)" in aarch64 | arm64) CPU=arm64 ;; *) CPU=amd64 ;; esac
FROM="https://github.com/navidrome/navidrome/releases/download/v$V/navidrome_$V"
case "$(uname -s)" in
  Linux) curl -fsSL --retry 3 "${FROM}_linux_$CPU.tar.gz" | tar xz ;;
  *) # Windows, in Git's shell
    curl -fsSL --retry 3 -o nd.zip "${FROM}_windows_$CPU.zip"
    7z x nd.zip > /dev/null && rm nd.zip ;;
esac
echo "Navidrome $V"
