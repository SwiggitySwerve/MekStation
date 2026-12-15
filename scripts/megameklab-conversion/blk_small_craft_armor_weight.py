"""Small Craft <armorWeight> divergence adapter backed by the single TypeScript owner.

Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 authority:
- BLKSmallCraftFile.java:125-128,154-183,200-204 (SmallCraft reads <armorWeight>)
- BLKFile.java:1368-1373,1950-1959 (writes <armorWeight> iff paid != installed; uniform armor tech side)
- SmallCraft.java:153-155,783-796 (installed getArmorWeight with primitive reversal and SI bonus)
- BLKAeroSpaceFighterFile.java:212, BLKConvFighterFile.java:174, BLKFixedWingSupportFile.java:168 (ignored)
- BuildingBlock.java:148,342-372,496-500,773-779 (case-insensitive block lookup and scalar doubles)
- TechConstants.java:394-399 (isClan tech levels, explicit -1 selects IS)

This module intentionally holds zero armor density tables, tonnage bands,
primitive factors, rounding formulas, or ULP tolerances. When a Small Craft BLK
contains <armorWeight>, parsing and paid-vs-installed divergence delegate
directly to the existing TypeScript single owners:
- src/services/conversion/smallCraftArmorWeight.ts (parseNativeSmallCraftArmorWeight)
- src/services/conversion/BlkExportAerospaceMetadata.ts (resolveSmallCraftBlkArmorWeightDivergence)
"""

from __future__ import annotations

import json
import math
import re
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Union

from blk_aerospace_tables import SC_ARMOR_ARCS
from blk_common import BLK_TECH_TYPES, validate_blk_tech_type
from blk_unit_fields import blk_mixed_chassis

_REPO_ROOT = Path(__file__).resolve().parents[2]
_INT_PATTERN = re.compile(r"^[+-]?\d+$")
_BRIDGE_TIMEOUT_SECONDS = 30

# tsx compiles the repository's TypeScript as CommonJS. Node 22 cannot infer
# its named exports when an ES module imports them from an eval script.
_TS_BRIDGE_SCRIPT = """
const { readFileSync } = require('node:fs');
const { resolveSmallCraftBlkArmorWeightDivergence } = require('./src/services/conversion/BlkExportAerospaceMetadata');
const { parseNativeSmallCraftArmorWeight } = require('./src/services/conversion/smallCraftArmorWeight');
const { TechBase } = require('./src/types/enums/TechBase');
const { isClanTechLevel } = require('./src/types/formats/ArmorTechSide');
const { AerospaceMotionType } = require('./src/types/unit/BaseUnitInterfaces');

const input = JSON.parse(readFileSync(0, 'utf8'));
const parsed = parseNativeSmallCraftArmorWeight({ armorWeight: input.rawArmorWeight });
if (!parsed.ok) {
  process.stdout.write(JSON.stringify({ ok: false, error: parsed.error }));
  process.exit(0);
}
if (!parsed.present) {
  process.stdout.write(JSON.stringify({ ok: true, paidTonnage: null }));
  process.exit(0);
}
const toTechBase = (side) => (side === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE);
const chassisTechBase = toTechBase(input.chassisTechBase);
const effectiveArmorTechBase =
  input.armorTechLevel === null
    ? chassisTechBase
    : isClanTechLevel(input.armorTechLevel)
      ? TechBase.CLAN
      : TechBase.INNER_SPHERE;
const motionType =
  input.motionType === 'SPHEROID'
    ? AerospaceMotionType.SPHEROID
    : AerospaceMotionType.AERODYNE;
try {
  const paidTonnage = resolveSmallCraftBlkArmorWeightDivergence({
    paidTonnage: parsed.value,
    tonnage: input.tonnage,
    techBase: toTechBase(input.techBase),
    chassisTechBase,
    effectiveArmorTechBase,
    motionType,
    structuralIntegrity: input.structuralIntegrity,
    armorTypeTag: input.armorTypeTag,
    ...(input.armorTypeByArc ? { armorTypeByArc: input.armorTypeByArc } : {}),
    armorByArc: input.armorByArc,
  });
  process.stdout.write(JSON.stringify({ ok: true, paidTonnage: paidTonnage ?? null }));
} catch (error) {
  process.stdout.write(
    JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}
""".strip()


def _find_matching_keys(tags: Mapping[str, Any], name: str) -> List[str]:
    folded = name.casefold()
    return [key for key in tags if key.casefold() == folded]


def _extract_non_empty_lines(raw: Any, label: str) -> List[str]:
    if isinstance(raw, bool) or raw is None:
        raise ValueError(f"Invalid SmallCraft {label}: {raw!r}")
    if isinstance(raw, str):
        return [line.strip() for line in raw.splitlines() if line.strip()]
    if isinstance(raw, list) and all(isinstance(item, str) for item in raw):
        return [item.strip() for item in raw if item.strip()]
    raise ValueError(f"Invalid SmallCraft {label}: {raw!r}")


def _parse_strict_int(raw: Any, label: str, *, minimum: int, maximum: int) -> int:
    lines = _extract_non_empty_lines(raw, label)
    if len(lines) != 1 or not _INT_PATTERN.match(lines[0]):
        raise ValueError(f"Invalid SmallCraft {label}: {raw!r}")
    value = int(lines[0])
    if value < minimum or value > maximum:
        raise ValueError(f"Invalid SmallCraft {label}: {value} (expected {minimum}..{maximum})")
    return value


def _parse_small_craft_si(tags: Mapping[str, Any]) -> int:
    """BLKSmallCraftFile.java:125-128 requires structural_integrity (non-negative int)."""
    for candidate in ("structural_integrity", "SI", "si"):
        matches = _find_matching_keys(tags, candidate)
        if len(matches) > 1:
            raise ValueError(f"Duplicate SmallCraft <{candidate}> tags")
        if len(matches) == 1:
            return _parse_strict_int(tags[matches[0]], matches[0], minimum=0, maximum=1_000_000)
    raise ValueError("Missing required SmallCraft <structural_integrity> tag for <armorWeight>")


def _parse_small_craft_armor_by_arc(tags: Mapping[str, Any]) -> Dict[str, int]:
    """BLKSmallCraftFile.java:170-183 requires exactly 4 non-negative integer armor arcs."""
    matches = _find_matching_keys(tags, "armor")
    if len(matches) > 1:
        raise ValueError("Duplicate SmallCraft <armor> tags")
    if not matches:
        raise ValueError("Missing required SmallCraft <armor> tag for <armorWeight>")
    lines = _extract_non_empty_lines(tags[matches[0]], "armor")
    if len(lines) != len(SC_ARMOR_ARCS):
        raise ValueError(f"Expected {len(SC_ARMOR_ARCS)} SmallCraft armor values, found {len(lines)}")
    values: List[int] = []
    for line in lines:
        if not _INT_PATTERN.match(line):
            raise ValueError(f"Invalid SmallCraft armor value: {line!r}")
        pts = int(line)
        if pts < 0:
            raise ValueError(f"Invalid SmallCraft armor value: {pts}")
        values.append(pts)
    return dict(zip(SC_ARMOR_ARCS, values))


def _parse_small_craft_armor_tech_level(tags: Mapping[str, Any], armor_type_tag: str) -> Optional[int]:
    """BLKFile.java:1950-1958: armor_tech_level takes precedence over armor_tech."""
    if armor_type_tag == "PATCHWORK":
        return None
    for candidate in ("armor_tech_level", "armor_tech"):
        matches = _find_matching_keys(tags, candidate)
        if len(matches) > 1:
            raise ValueError(f"Duplicate SmallCraft <{candidate}> tags")
        if len(matches) == 1:
            return _parse_strict_int(tags[matches[0]], candidate, minimum=-1, maximum=999)
    return None


def _invoke_ts_small_craft_owner(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Call the single TypeScript Small Craft armorWeight owner through tsx."""
    try:
        completed = subprocess.run(
            ["node", "--require", "tsx/cjs", "-e", _TS_BRIDGE_SCRIPT],
            input=json.dumps(payload),
            text=True,
            encoding="utf-8",
            capture_output=True,
            cwd=str(_REPO_ROOT),
            timeout=_BRIDGE_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise RuntimeError(f"Failed to invoke TypeScript SmallCraft armorWeight owner: {exc}") from exc

    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "").strip()
        raise RuntimeError(
            f"TypeScript SmallCraft armorWeight owner failed (exit {completed.returncode}): {detail}"
        )

    try:
        result = json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(
            f"TypeScript SmallCraft armorWeight owner returned invalid JSON: {completed.stdout!r}"
        ) from exc

    if not isinstance(result, dict) or "ok" not in result:
        raise RuntimeError(f"Unexpected SmallCraft armorWeight owner payload: {result!r}")
    return result


def resolve_small_craft_paid_armor_tonnage(
    tags: Mapping[str, Any],
    *,
    sub_type: str,
    tonnage: Union[int, float],
    tech_type_str: str,
    motion_type: str,
    armor: Mapping[str, Any],
) -> Optional[Union[int, float]]:
    """Return divergent Small Craft paid armor tonnage (including 0) or None.

    - Non-SmallCraft families (fighters, FixedWingSupport) always return None
      without inspecting <armorWeight> or invoking Node.
    - SmallCraft without <armorWeight> returns None without invoking Node.
    - SmallCraft with <armorWeight> validates structural facts and delegates
      parsing and paid-vs-installed divergence to the single TypeScript owner.
    """
    if sub_type != "SmallCraft":
        return None

    weight_keys = _find_matching_keys(tags, "armorWeight")
    if not weight_keys:
        return None
    if len(weight_keys) > 1:
        raise ValueError(f"Duplicate SmallCraft <armorWeight> tags: {weight_keys!r}")

    raw_armor_weight = tags[weight_keys[0]]
    if isinstance(raw_armor_weight, bool) or raw_armor_weight is None or not (
        isinstance(raw_armor_weight, str)
        or (isinstance(raw_armor_weight, list) and all(isinstance(x, str) for x in raw_armor_weight))
    ):
        raise ValueError(f"Invalid SmallCraft armorWeight: {raw_armor_weight!r}")

    if isinstance(tonnage, bool) or not isinstance(tonnage, (int, float)) or not math.isfinite(tonnage) or tonnage <= 0:
        raise ValueError(f"Invalid SmallCraft tonnage for <armorWeight>: {tonnage!r}")

    validated_tech_type = validate_blk_tech_type(tech_type_str)
    mixed_chassis = blk_mixed_chassis(validated_tech_type)
    chassis_side = mixed_chassis if mixed_chassis is not None else BLK_TECH_TYPES[validated_tech_type][0]

    armor_type_tag = armor.get("type")
    if not isinstance(armor_type_tag, str) or not armor_type_tag:
        raise ValueError(f"Invalid SmallCraft armor type for <armorWeight>: {armor_type_tag!r}")

    structural_integrity = _parse_small_craft_si(tags)
    armor_by_arc = _parse_small_craft_armor_by_arc(tags)
    armor_tech_level = _parse_small_craft_armor_tech_level(tags, armor_type_tag)
    armor_type_by_arc = armor.get("typeByArc")

    response = _invoke_ts_small_craft_owner({
        "rawArmorWeight": raw_armor_weight,
        "tonnage": tonnage,
        "techBase": chassis_side,
        "chassisTechBase": chassis_side,
        "armorTechLevel": armor_tech_level,
        "motionType": motion_type,
        "structuralIntegrity": structural_integrity,
        "armorTypeTag": armor_type_tag,
        "armorTypeByArc": armor_type_by_arc,
        "armorByArc": armor_by_arc,
    })

    if not response.get("ok"):
        raise ValueError(str(response.get("error") or "Invalid SmallCraft armorWeight"))

    paid = response.get("paidTonnage")
    if paid is None:
        return None
    if isinstance(paid, bool) or not isinstance(paid, (int, float)) or not math.isfinite(paid) or paid < 0:
        raise RuntimeError(f"Invalid paidTonnage returned by TypeScript owner: {paid!r}")
    if paid == 0:
        return 0
    return int(paid) if float(paid).is_integer() else float(paid)
