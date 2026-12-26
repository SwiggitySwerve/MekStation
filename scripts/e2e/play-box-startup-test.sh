#!/usr/bin/env bash
# Exercise the real launcher and teardown, failing only the requested keeper.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
REAL_UNSHARE=$(command -v unshare)
export REAL_UNSHARE
export TMPDIR="$root/data"
mkdir "$TMPDIR"
cat > "$root/unshare" <<'SH'
#!/usr/bin/env bash
if [[ $1 == -n ]]; then
  if [[ $FAIL_GUEST == a ]] || ! mkdir "$MARK" 2>/dev/null; then
    echo "Injected guest $FAIL_GUEST failure" >&2
    case "$MODE" in
      eof) exec 1>&-; exec sleep infinity ;;
      silent) exec sleep infinity ;;
      exit) exit 17 ;;
    esac
  fi
fi
exec "$REAL_UNSHARE" "$@"
SH
chmod +x "$root/unshare"
failed=0
for scenario in a-exit b-exit a-eof a-silent; do
  guest=${scenario%-*}
  mode=${scenario#*-}
  expected="Guest $guest network failed to start"
  case "$mode" in
    eof) expected+=": EOF before readiness" ;;
    silent) expected+=": readiness timeout" ;;
  esac
  status=0
  PATH="$root:$PATH" MODE=$mode MARK="$root/first" FAIL_GUEST=$guest \
    timeout 15s scripts/e2e/play-box.sh code HEAD >"$root/log" 2>&1 || status=$?
  if [[ $status == 1 ]] && grep -q "Injected guest $guest failure" "$root/log" &&
    grep -q "$expected" "$root/log" && ! compgen -G "$TMPDIR/tmp.*" >/dev/null; then
    echo "Guest $guest $mode failure propagated and cleaned up"
  else
    cat "$root/log" >&2
    echo "Guest $guest startup regression in $mode (exit $status)" >&2
    failed=1
  fi
done
exit "$failed"
