#!/usr/bin/env bash
# Run from the repository root after a production build with
# NEXT_PUBLIC_E2E_MODE=true NEXT_PUBLIC_E2E_TEST=true npm run build
set -euo pipefail
scenario=${1:?provide scenario and built commit}
case "$scenario" in
  battle|device-battle|combat|roster|hidden|two-restart|vault-restart|device-restart|restart|link10|grace-return|standin|link90|link300|reload|code) ;;
  *) echo "Use battle, device-battle, combat, roster, hidden, two-restart, vault-restart, device-restart, restart, link10, grace-return, standin, link90, link300, reload or code followed by the built commit" >&2; exit 2 ;;
esac
# The third argument may point at a different built worktree.
checkout=$(realpath -e -- "${3:-$PWD}")
[[ -f "$checkout/.next/standalone/server.js" ]] || { echo "Build missing in $checkout" >&2; exit 2; }
commit=$(git -C "$checkout" rev-parse --verify --end-of-options "${2:?provide built commit}^{commit}")
[[ $commit == "$(git -C "$checkout" rev-parse HEAD)" ]] || { echo "Checkout differs from requested commit" >&2; exit 2; }
echo "$scenario $commit $checkout"
# Serialize sessions from this checkout, including direct invocations.
exec 8<"$0"
flock -n 8 || { echo "A play box is already running" >&2; exit 2; }
box=$(mktemp -d)
trap 'rm -rf -- "$box"' EXIT
# Exiting PID 1 tears down all descendants, including browser subprocesses.
unshare -Urnpf --mount-proc --kill-child node --import tsx e2e/play-box.ts "$box" "$scenario" "$checkout"
