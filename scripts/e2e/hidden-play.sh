#!/usr/bin/env bash
# Run the five-round fog-of-war scenario through the shared namespace launcher.
set -euo pipefail
exec scripts/e2e/play-box.sh hidden "${1:-HEAD}" "${2:-$PWD}"
