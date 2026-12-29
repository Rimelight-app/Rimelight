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
# Into a file, not into a pipe: a second try would add to what is in that.
get() { curl -fsSL --retry 5 --retry-all-errors -o nd.part "$1"; }
case "$(uname -s)" in
  Linux) get "${FROM}_linux_$CPU.tar.gz"; tar xzf nd.part ;;
  *) # Windows, in Git's shell
    get "${FROM}_windows_$CPU.zip"; 7z x nd.part > /dev/null ;;
esac
rm nd.part
echo "Navidrome $V"
