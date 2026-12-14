"""
unit_index.py — per-family ``index.json`` generator for converted unit catalogs.

Writes ``<units-dir>/<family>/index.json`` in the same shape as
``public/data/units/battlemechs/index.json`` (``version``, ``generatedAt``,
``totalUnits``, ``units[]``), with one addition: each entry carries ``unitType``,
because the loader must not assume every catalog is BattleMechs. Aerospace-family
entries also carry ``subType``: a Fixed-Wing Support unit is a "Conventional
Fighter" by ``unitType`` but takes support-vehicle weight classes
(EntityWeightClass.java:302-309 at 48fcb2f64), and the list reads weight class
from the index. Support Vehicle entries carry ``motionType`` for the same reason:
their Small/Medium/Large Support class depends on the movement mode
(EntityWeightClass.java:80-97). Battle Armor entries carry ``weightClass`` for
the same reason: ``tonnage`` is squad transport tonnage rather than suit class
(BLKBattleArmorFile.java:86-90, BattleArmor.java:1180-1207,
EntityWeightClass.java:48-52 at 48fcb2f64).

A unit's identity is (family, id) (owner ruling 2026-11-01), so ids must be
unique within a family and may repeat across families: ``tomahawk-c`` is both a
BattleMech and an aerospace fighter. Before writing anything it checks every
selected family; a duplicate id, or a family named with ``--family`` that does
not exist, exits 1 and writes nothing. Without ``--write`` it is a dry run, so a
scratch directory can be checked without touching ``public/data``.

The three pre-ingest synthetic battle armor BV fixtures stay available to
their existing consumers but are deliberately excluded from source indexes.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_UNITS_ROOT = _REPO_ROOT / "public" / "data" / "units"

DEFAULT_FAMILIES = ("vehicles", "aerospace", "capital", "infantry", "battlearmor")
ALLOWED_FAMILIES = (*DEFAULT_FAMILIES, "protomechs")
# Shared with the Node catalog reader so CI identity joins need no Python.
# Preserve these exports for the generator and schema-validation consumers.
_INDEX_RULES = json.loads((Path(__file__).parent / "unit-index-rules.json").read_text(encoding="utf-8"))
NON_UNIT_FILES = frozenset(_INDEX_RULES["nonUnits"])
LEGACY_FIXTURES = {family: frozenset(files) for family, files in _INDEX_RULES["fixtures"].items()}

# The one owner of the index file shape. mtf_converter.generate_index (the
# BattleMech index) uses these too; family indexes add `unitType` after `model`.
INDEX_VERSION = "1.0.0"
INDEX_COLUMNS = ("id", "chassis", "model", "tonnage", "techBase", "year", "role", "rulesLevel", "path")
# Unit types whose index entries add the catalog `subType` after `unitType`.
SUBTYPE_UNIT_TYPES = frozenset(("Aerospace", "Conventional Fighter", "Small Craft"))
# Unit types whose index entries add the catalog `motionType` after `unitType`.
MOTION_TYPE_UNIT_TYPES = frozenset(("Support Vehicle",))
# Unit types whose index entries add the catalog `weightClass` after `unitType`.
WEIGHT_CLASS_UNIT_TYPES = frozenset(("BattleArmor", "Battle Armor"))


def index_envelope(units: List[Dict[str, Any]], generated_at: Optional[str] = None) -> Dict[str, Any]:
    return {
        "version": INDEX_VERSION,
        "generatedAt": generated_at or datetime.now().isoformat(),
        "totalUnits": len(units),
        "units": units,
    }


def build_index_entry(unit: Dict[str, Any], path: str) -> Dict[str, Any]:
    entry: Dict[str, Any] = {}
    for column in INDEX_COLUMNS:
        if column == "path":
            entry["path"] = path
        elif column == "tonnage" and unit["unitType"] == "Infantry":
            # The index requires a number; zero marks unavailable converter weight.
            entry["tonnage"] = unit.get("tonnage", 0)
        elif column == "role":
            entry["role"] = unit.get("role") or ""
        else:
            entry[column] = unit[column]
        if column == "model":
            entry["unitType"] = unit["unitType"]
            if unit["unitType"] in SUBTYPE_UNIT_TYPES:
                entry["subType"] = unit["subType"]
            if unit["unitType"] in MOTION_TYPE_UNIT_TYPES:
                entry["motionType"] = unit["motionType"]
            if unit["unitType"] in WEIGHT_CLASS_UNIT_TYPES:
                entry["weightClass"] = unit["weightClass"]
    return entry


def generate_index(family_dir: Path, generated_at: Optional[str] = None) -> Dict[str, Any]:
    units: List[Dict[str, Any]] = []
    for unit_file in sorted(family_dir.rglob("*.json")):
        rel = unit_file.relative_to(family_dir).as_posix()
        if unit_file.name in NON_UNIT_FILES or rel in LEGACY_FIXTURES.get(family_dir.name, ()):
            continue
        unit = json.loads(unit_file.read_text(encoding="utf-8"))
        units.append(build_index_entry(unit, rel))
    units.sort(key=lambda u: (u["chassis"], u["model"], u["id"]))
    return index_envelope(units, generated_at)


def find_duplicate_ids(ids: List[str]) -> List[str]:
    """Ids that occur more than once in one family, each listed once, in first-seen order."""
    seen: Dict[str, int] = {}
    for unit_id in ids:
        seen[unit_id] = seen.get(unit_id, 0) + 1
    return [unit_id for unit_id, count in seen.items() if count > 1]


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Generate per-family unit index.json files.")
    parser.add_argument("--units-dir", default=str(_UNITS_ROOT), help="Directory holding the family subdirectories.")
    parser.add_argument(
        "--family",
        action="append",
        help=f"Converted family to index (repeatable), one of {list(ALLOWED_FAMILIES)}; default {list(DEFAULT_FAMILIES)}.",
    )
    parser.add_argument("--write", action="store_true", help="Write the index files. Default is a dry run.")
    args = parser.parse_args(argv)

    units_dir = Path(args.units_dir)
    if not units_dir.is_dir():
        print(f"unit_index: units dir {units_dir} not found; nothing indexed")
        return 1
    families = list(dict.fromkeys(args.family or DEFAULT_FAMILIES))
    # Only the converted families. The BattleMech index belongs to mtf_converter and the shipped
    # catalog, which the owner ruling of 2026-11-01 does not allow editing; typos, path forms
    # and the units root itself are refused too, before anything is written.
    unknown = [family for family in families if family not in ALLOWED_FAMILIES]
    if unknown:
        print(f"unit_index: {unknown} not in {list(ALLOWED_FAMILIES)}; no index written")
        return 1
    indexes: Dict[str, Dict[str, Any]] = {}
    for family in families:
        family_dir = units_dir / family
        if family_dir.is_dir():
            indexes[family] = generate_index(family_dir)
        elif args.family:
            # A named family must exist; a typo would otherwise leave a stale index in place.
            print(f"unit_index: family {family} not found at {family_dir}; no index written")
            return 1
        else:
            print(f"  skip {family}: {family_dir} not found")

    duplicates = 0
    for family, index in indexes.items():
        print(f"  {family}: {index['totalUnits']} units")
        for unit_id in find_duplicate_ids([u["id"] for u in index["units"]]):
            print(f"  DUPLICATE {family}/{unit_id}")
            duplicates += 1
    if duplicates:
        print(f"unit_index: {duplicates} duplicate id(s) within a family; no index written")
        return 1

    if args.write:
        written = list(indexes)
        for family in written:
            (units_dir / family / "index.json").write_text(
                json.dumps(indexes[family], indent=2, ensure_ascii=False), encoding="utf-8"
            )
        print(f"unit_index: wrote {len(written)} index file(s) under {units_dir}")
    else:
        print("unit_index: dry run, nothing written (use --write)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
