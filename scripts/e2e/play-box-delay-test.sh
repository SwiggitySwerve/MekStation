#!/usr/bin/env bash
# Exercise a slow teammate while the phone wins initiative. Keep the real
# dice rolls and flag a run that didn't reach the case the regression needs.
set -euo pipefail
case "${1:-}" in
  battle|hidden) ;;
  *) echo "Use battle or hidden followed by the built commit and optional checkout" >&2; exit 2 ;;
esac
log=$(mktemp)
trap 'rm -f -- "$log"' EXIT
PLAY_BOX_DELAY_A=1 scripts/e2e/play-box.sh "$@" | tee "$log"
if ! grep -Eq '^PROOF initiative roll and Go first [0-9]+ phone$' "$log"; then
  echo "No phone initiative win observed. Repeat to exercise the delayed guest." >&2
  exit 1
fi
