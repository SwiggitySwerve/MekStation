#!/usr/bin/env bash
# Records everything the Python converters write, as the reference for compare-python.ts.
#
#   scripts/unit-conversion/record-python.sh <run-name> [commit]
#
# Temporary: it goes when the Python converters go. Python runs from a frozen
# copy of the commit (default origin/main), never from this checkout, and
# writes only below $CACHE. Takes three to four minutes.
#
# Needs in $CACHE (default ~/.cache/mekstation-toolchain): mm-data, checked out
# at the commit pinned below, and pyenv, a Python environment with jsonschema.
set -euo pipefail
export CACHE=${CACHE:-$HOME/.cache/mekstation-toolchain}
export RUN=${1:?run name} COMMIT=${2:-origin/main}
export PIN=50f7efef0c9f775b0258f8283525ed4f906e1985 STAMP=2026-12-22T00:00:00
export OUT=$CACHE/unit-port/python/$RUN TREE=$CACHE/unit-port/python-tree-$RUN
export MM=$CACHE/mm-data MEK=$CACHE/mm-data/data/mekfiles PY=$CACHE/pyenv/bin/python PYTHONUTF8=1
REPO=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); export REPO
export C=$TREE/scripts/megameklab-conversion

[ "$(git -C "$MM" rev-parse HEAD)" = "$PIN" ] || { echo "mm-data is not at $PIN" >&2; exit 1; }
[ ! -e "$OUT" ] && [ ! -e "$TREE" ] || { echo "$RUN exists already; use another name" >&2; exit 1; }
mkdir -p "$OUT/logs" "$OUT/source" "$OUT/schema" "$TREE"
git -C "$REPO" archive "$COMMIT" scripts src config public/data/equipment docs/data | tar -x -C "$TREE"
cd "$OUT"

# Every command runs in $OUT with a relative --output, so no run log names the run.
run() {
  local name=$1 code=0
  shift
  "$@" >"logs/$name.out" 2>"logs/$name.err" || code=$?
  echo "$name exit=$code" >>logs/exit-codes.txt
}
export -f run
parallel() { xargs -P 6 -d '\n' -I{} nice bash -c '{}'; }

parallel <<'J'
run convert-battlemechs $PY -B $C/mtf_converter.py --source $MEK/meks --output catalog/battlemechs --generate-index --generated-at $STAMP
run convert-battlemechs-keep-ids $PY -B $C/mtf_converter.py --source $MEK/meks --output catalog-keep-ids/battlemechs --generate-index --generated-at $STAMP --preserve-ids-from $REPO/public/data/units/battlemechs
run convert-vehicles $PY -B $C/blk_vehicle_converter.py --source $MEK/vehicles --output catalog/vehicles
run convert-aerospace $PY -B $C/blk_aerospace_converter.py --source $MEK --output catalog/aerospace
run convert-battlearmor $PY -B $C/blk_battlearmor_converter.py --source $MEK/battlearmor --output catalog/battlearmor
run convert-infantry $PY -B $C/blk_infantry_converter.py --source $MEK/infantry --output catalog/infantry
run convert-protomechs $PY -B $C/blk_protomech_converter.py --source $MEK/protomeks --output catalog/protomechs
run convert-capital $PY -B $C/blk_capital_converter.py --source $MEK --output catalog/capital
run strict-full $PY -B $C/export_vehicle_aero_json.py $MEK strict/full --strict
run export-vehicle-aero $PY -B $C/export_vehicle_aero_json.py $MEK export-vehicle-aero
run provenance $PY -B $C/source_provenance.py --repo $MM --commit $PIN --repository https://github.com/MegaMek/mm-data
run inventory $PY -B $C/source_inventory.py --repo $MM --commit $PIN --repository https://github.com/MegaMek/mm-data
run regenerate-text-check $PY -B $C/mtf_converter.py --source $MEK/meks --output $REPO/public/data/units/battlemechs --regenerate-text --check
J
for family in battlemechs vehicles aerospace capital battlearmor infantry protomeks; do
  echo "run strict-$family \$PY -B \$C/export_vehicle_aero_json.py \$MEK strict/$family --strict --family $family"
  echo "run objects-$family \$PY -B \$C/export_vehicle_aero_json.py \$MEK objects/$family --strict --family $family --catalog-objects"
done | parallel
cp -r "$TREE/validation-output" validation-output
cp logs/provenance.out source/provenance.json
cp logs/inventory.out source/inventory.json
# unit_index has no option for the time; only that value is replaced.
run index "$PY" -B -c "
import sys; sys.path.insert(0, sys.argv.pop(1))
import unit_index as u; g = u.generate_index
u.generate_index = lambda d: g(d, '$STAMP')
sys.exit(u.main())" "$C" --units-dir catalog --write --family vehicles --family aerospace --family capital --family infantry --family battlearmor --family protomechs
parallel <<'J'
run schema-committed $PY -B $REPO/scripts/megameklab-conversion/run_schema_validation_only.py --shape all --strict --report-path $OUT/schema/committed.json
run schema-converted $PY -B $C/run_schema_validation_only.py --shape unit --strict --units-dir $OUT/catalog --report-path $OUT/schema/converted.json
J

find . -type f ! -path './logs/*' ! -name SHA256SUMS -print0 | LC_ALL=C sort -z | xargs -0 sha256sum >SHA256SUMS
if grep -v 'exit=0$' logs/exit-codes.txt; then exit 1; fi
echo "$(wc -l <SHA256SUMS) files recorded in $OUT"
