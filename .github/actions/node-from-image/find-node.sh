#!/usr/bin/env bash
# Adds the newest Node of the runner's tool cache that .nvmrc accepts to PATH
# and sets the output found=true. Prints why and sets found=false when it finds
# none, on Windows and macOS, and for a .nvmrc that is not a plain version.
set -euo pipefail

not_found() {
  echo "$1; actions/setup-node takes over"
  echo 'found=false' >> "$GITHUB_OUTPUT"
  exit 0
}

want=$(tr -d '[:space:]' < .nvmrc)
want=${want#v}
[[ $want =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || not_found ".nvmrc names '$want'"
[[ $RUNNER_OS == Linux ]] || not_found "Runner is $RUNNER_OS"
arch=${RUNNER_ARCH,,}

# The runner writes <arch>.complete last, so a folder without it is unfinished.
newest=$(
  for marker in "$RUNNER_TOOL_CACHE/node/$want/$arch.complete" \
    "$RUNNER_TOOL_CACHE/node/$want".*/"$arch.complete"; do
    [[ -f $marker && -x ${marker%.complete}/bin/node ]] && echo "${marker%.complete}"
  done | sort -V | tail -n 1
) || true
[[ -n $newest ]] || not_found "No Node $want for $arch in $RUNNER_TOOL_CACHE"

echo "Node $("$newest/bin/node" --version) from $newest"
echo "$newest/bin" >> "$GITHUB_PATH"
echo 'found=true' >> "$GITHUB_OUTPUT"
# TypeScript errors become annotations, as with actions/setup-node.
echo "::add-matcher::$(dirname "${BASH_SOURCE[0]}")/tsc-matcher.json"
