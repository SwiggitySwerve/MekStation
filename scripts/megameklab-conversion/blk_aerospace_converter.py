"""
BLK Aerospace Converter

Converts MegaMek BLK files for aerospace units:
  - Aerospace Fighters (UnitType: Aero / AeroSpaceFighter)
  - Conventional Fighters (UnitType: ConvFighter / FixedWingSupport)
  - Small Craft (UnitType: SmallCraft)

Output: public/data/units/aerospace/<name>.json
Manifest: public/data/units/aerospace/units-manifest.json

Usage:
    python blk_aerospace_converter.py \\
        --source /path/to/mm-data/data/mekfiles \\
        --output /path/to/public/data/units/aerospace

Source directories scanned: fighters/, convfighter/, smallcraft/, vehicles/
Skips DropShips, JumpShips, WarShips with a log entry.
"""

import logging
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from blk_aerospace_qualifiers import parse_aerospace_armor, parse_aerospace_qualifiers
from blk_small_craft_armor_weight import resolve_small_craft_paid_armor_tonnage
from blk_aerospace_tables import (
    AERO_ARMOR_ARCS,
    AERO_LOCATION_MAP,
    AEROSPACE_UNIT_TYPES,
    ASF_TYPES,
    CF_TYPES,
    COCKPIT_CODE_MAP,
    DEFAULT_SOURCE_SUBDIRS,
    SC_ARMOR_ARCS,
    SC_LOCATION_MAP,
    SC_TYPES,
    UNSUPPORTED_UNIT_TYPES,
    map_aerospace_motion,
)
from blk_conversion_runner import (
    BlkConversionConfig,
    collect_subdir_blk_files,
    run_blk_conversion,
    run_manifest_range_parity,
)
from blk_unit_fields import mixed_chassis_fields, parse_fluff, parse_location_equipment, parse_mul_id, parse_quirk_fields
from blk_vehicle_converter import FIXED_WING_SUPPORT_MEDIUM_MAX_TONS, SUPPORT_SMALL_BELOW_TONS

# Shared BLK helpers + enum_mappings re-exports — see blk_common.py for the
# extraction rationale (2026-04-25 maintenance sweep).
from blk_common import (
    default_mm_data_root,
    extract_tags,
    generate_id_from_name,
    get_string,
    map_blk_engine_code,
    map_blk_tech_type,
    map_year_to_era,
    maximum_thrust,
    parse_armor_array,
    parse_number,
    remove_comments,
)


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Unit types handled by this converter

# Unit types to skip with warning

# Sub-type classification

# Armor arc order in BLK: Nose, Right Wing, Left Wing, Aft

# Equipment location tag → output key

# Small craft use "side" instead of "wing"

# Armor type code → string (pinned aerospace EquipmentType constants)

# Cockpit code → string

# Motion type for aerospace


# ---------------------------------------------------------------------------
# Aerospace-specific helpers
# ---------------------------------------------------------------------------

def map_cockpit_code(code: Any) -> str:
    """Map numeric cockpit_type code to enum string."""
    if code is None:
        return "STANDARD"
    try:
        return COCKPIT_CODE_MAP.get(int(float(str(code))), "STANDARD")
    except (ValueError, TypeError):
        return "STANDARD"


# EntityWeightClass.java (MegaMek 48fcb2f64:76,92-93,100,302-318): ASFWeightLimits = {0, 45, 70, 100},
# FixedWingSupport limits (<5, <=100, >100), SmallCraft single class.
# Mirrors src/utils/construction/aerospace/weightClass.ts (single TypeScript owner). Both FWS cuts
# come from supportSizeClass.json: SUPPORT_SMALL_BELOW_TONS (<5) and
# FIXED_WING_SUPPORT_MEDIUM_MAX_TONS (<=100).
ASF_WEIGHT_LIMITS = ((45, "LIGHT"), (70, "MEDIUM"))


def get_weight_class(tonnage: float, unit_type_raw: str) -> str:
    """EntityWeightClass.getWeightClass(double, Entity) for aerospace units.

    Mirrors src/utils/construction/aerospace/weightClass.ts (pinned MegaMek 48fcb2f64).
    An unknown unit type raises KeyError instead of guessing.
    """
    if unit_type_raw == "FixedWingSupport":
        if tonnage < SUPPORT_SMALL_BELOW_TONS:
            return "SMALL_SUPPORT"
        return "LARGE_SUPPORT" if tonnage > FIXED_WING_SUPPORT_MEDIUM_MAX_TONS else "MEDIUM_SUPPORT"
    if unit_type_raw in SC_TYPES:
        return "SMALL_CRAFT"
    if unit_type_raw in ASF_TYPES or unit_type_raw in CF_TYPES:
        for limit, label in ASF_WEIGHT_LIMITS:
            if tonnage <= limit:
                return label
        return "HEAVY"
    raise KeyError(f"Unsupported aerospace unit type for weightClass: {unit_type_raw!r}")


# ---------------------------------------------------------------------------
# Converter core
# ---------------------------------------------------------------------------

def convert_aerospace_blk(blk_path: Path, logger: logging.Logger) -> Optional[Dict[str, Any]]:
    """Parse one BLK file and return an aerospace unit JSON dict."""
    try:
        content = blk_path.read_text(encoding="utf-8", errors="replace")
    except OSError as e:
        logger.warning(f"Cannot read {blk_path}: {e}")
        return None

    clean = remove_comments(content)
    tags = extract_tags(clean)

    unit_type_raw = get_string(tags, "UnitType")
    if unit_type_raw is None:
        logger.warning(f"Skipping {blk_path.name}: missing UnitType tag")
        return None

    if unit_type_raw in UNSUPPORTED_UNIT_TYPES:
        logger.info(f"Skipping {blk_path.name}: unsupported type '{unit_type_raw}'")
        return None

    if unit_type_raw not in AEROSPACE_UNIT_TYPES:
        logger.debug(f"Skipping {blk_path.name}: not an aerospace type ('{unit_type_raw}')")
        return None

    # --- Sub-type ---
    if unit_type_raw in ASF_TYPES:
        sub_type = "AerospaceFighter"
        unit_type_out = "Aerospace"
    elif unit_type_raw in CF_TYPES:
        sub_type = "FixedWingSupport" if unit_type_raw == "FixedWingSupport" else "ConventionalFighter"
        unit_type_out = "Conventional Fighter"
    else:
        sub_type = "SmallCraft"
        unit_type_out = "Small Craft"

    # --- Required fields ---
    name = get_string(tags, "Name")
    if not name:
        logger.warning(f"Skipping {blk_path.name}: missing Name tag")
        return None

    model = get_string(tags, "Model", "model") or ""

    year_raw = parse_number(get_string(tags, "year", "Year"))
    if year_raw is None:
        logger.warning(f"Skipping {blk_path.name}: missing year tag")
        return None
    year = int(year_raw)

    tonnage_raw = parse_number(get_string(tags, "tonnage", "Tonnage"))
    if tonnage_raw is None:
        logger.warning(f"Skipping {blk_path.name}: missing tonnage tag")
        return None
    tonnage = int(tonnage_raw) if tonnage_raw == int(tonnage_raw) else tonnage_raw

    # --- Classification ---
    tech_type_str = tags.get("type", tags.get("Type", "IS Level 2"))
    tech_base, rules_level = map_blk_tech_type(tech_type_str, year)
    era = map_year_to_era(year)

    # --- Motion type ---
    motion_raw = get_string(tags, "motion_type") or "Aerodyne"
    motion_type = map_aerospace_motion(motion_raw)

    # --- Thrust / movement ---
    safe_thrust = int(parse_number(get_string(tags, "SafeThrust", "safeThrust")) or 0)
    max_thrust = maximum_thrust(safe_thrust)

    # --- Fuel ---
    fuel = int(parse_number(get_string(tags, "fuel", "Fuel")) or 0)

    # --- Structural integrity ---
    # Fighters and conventional fighters carry no SI tag: MegaMek derives it
    # (Aero.autoSetSI, Aero.java:804-808) from tonnage and safe thrust.
    # FixedWingSupport overrides that to walk MP only (FixedWingSupport.java:135-138).
    # Small craft read structural_integrity (BLKSmallCraftFile.java:125-128).
    if unit_type_raw == "FixedWingSupport":
        si = safe_thrust
    elif sub_type in ("AerospaceFighter", "ConventionalFighter"):
        si = max(math.floor(float(tonnage) / 10), safe_thrust)
    else:
        si = int(parse_number(get_string(tags, "SI", "si", "structural_integrity")) or 0)

    # --- Heat sinks ---
    # BLKAeroSpaceFighterFile.java:91-95 and BLKConvFighterFile.java:86-89
    # require this source block; zero is a supplied count, not an omission.
    if sub_type in ("AerospaceFighter", "ConventionalFighter") and not any(
        tag in tags for tag in ("heatsinks", "Heatsinks")
    ):
        raise ValueError(f"{blk_path.name}: missing required <heatsinks> tag")
    heatsinks = int(parse_number(get_string(tags, "heatsinks", "Heatsinks")) or 0)
    # Both fighter loaders also require sink_type; retain the existing alias.
    if sub_type in ("AerospaceFighter", "ConventionalFighter") and not any(
        tag in tags for tag in ("sink_type", "heat_sinks")
    ):
        raise ValueError(f"{blk_path.name}: missing required <sink_type> tag")
    sink_type = int(parse_number(get_string(tags, "sink_type", "heat_sinks")) or 0)
    hs_type_str = "DOUBLE" if sink_type == 1 else "SINGLE"

    # --- Engine ---
    engine_code = tags.get("engine_type")
    if sub_type == "SmallCraft":
        # MegaMek 48fcb2f6 BLKSmallCraftFile.java:146-147 never reads this tag.
        # SmallCraft.java:128-130 retains ICE as a runtime placeholder, not a
        # construction engine choice. Preserve the raw fact in the diagnostic.
        engine_type_str = "ICE"
        logger.info(f"{blk_path}: ignored raw engine_type={engine_code!r}; upstream SmallCraft ICE placeholder")
    else:
        engine_type_str = map_blk_engine_code(engine_code)

    # --- Cockpit ---
    cockpit_code = get_string(tags, "cockpit_type")
    cockpit_type_str = map_cockpit_code(cockpit_code)

    # --- Armor ---
    armor_raw = tags.get("armor") or tags.get("Armor")
    armor_values = parse_armor_array(armor_raw)
    # Codes 43-51 are BAR for every aircraft; only BLKFixedWingSupportFile reads the rating.
    armor = parse_aerospace_armor(tags, reads_bar_rating=unit_type_raw == "FixedWingSupport")
    source_qualifiers = parse_aerospace_qualifiers(tags)

    # Arc-based armor — ASF/CF use Nose/RW/LW/Aft; SmallCraft use Nose/RS/LS/Aft
    is_small_craft = sub_type == "SmallCraft"
    arc_names = SC_ARMOR_ARCS if is_small_craft else AERO_ARMOR_ARCS
    armor_by_arc: Dict[str, int] = {}
    for i, arc in enumerate(arc_names):
        if i < len(armor_values):
            armor_by_arc[arc] = armor_values[i]

    # BLKSmallCraftFile.java:200-204 & BLKFile.java:1371-1373: SmallCraft-only paid armor mass.
    paid_armor_tonnage = resolve_small_craft_paid_armor_tonnage(
        tags,
        sub_type=sub_type,
        tonnage=tonnage,
        tech_type_str=tech_type_str,
        motion_type=motion_type,
        armor=armor,
    )

    # --- Equipment ---
    loc_map = SC_LOCATION_MAP if is_small_craft else AERO_LOCATION_MAP
    equipment = parse_location_equipment(tags, loc_map)

    # MiscType.createLAMBombBay registers exactly "Bomb Bay" (F_BOMB_BAY).
    # Bomb weapons and Bombast Lasers are separate equipment; Java ignores bombcount/bombs tags.
    bomb_capacity = sum(e["name"].casefold() == "bomb bay" for e in equipment)
    has_bomb_bay = bomb_capacity > 0

    # --- Small craft extras ---
    crew = int(parse_number(get_string(tags, "crew")) or 0)
    passengers = int(parse_number(get_string(tags, "passengers")) or 0)
    cargo_capacity = 0.0
    escape_pods = int(parse_number(get_string(tags, "escapepods", "escape_pods")) or 0)
    life_boats = int(parse_number(get_string(tags, "lifeboats", "life_boats")) or 0)

    # Parse cargo from transporters tag
    transporters = source_qualifiers.get("transporters", [])
    if transporters:
        for tline in transporters:
            if tline.startswith("cargobay:"):
                parts = tline.split(":")
                if len(parts) >= 2:
                    try:
                        cargo_capacity += float(parts[1])
                    except ValueError:
                        pass

    # --- Misc ---
    mul_id = parse_mul_id(tags)
    role = get_string(tags, "role")
    source = get_string(tags, "source")

    weight_class = get_weight_class(float(tonnage), unit_type_raw)

    # --- Fluff ---
    fluff = parse_fluff(tags)

    # --- Assemble ---
    unit_id = generate_id_from_name(name, model)
    output: Dict[str, Any] = {
        "id": unit_id,
        "chassis": name,
        "model": model,
        "unitType": unit_type_out,
        "subType": sub_type,
        "techBase": tech_base,
        "rulesLevel": rules_level,
        "era": era,
        "year": year,
        "tonnage": tonnage,
        "weightClass": weight_class,
        "motionType": motion_type,
        "movement": {
            "safeThrust": safe_thrust,
            "maxThrust": max_thrust,
        },
        "fuel": fuel,
        "structuralIntegrity": si,
        "engine": {
            "type": engine_type_str,
        },
        "heatSinks": {
            "type": hs_type_str,
            "count": heatsinks,
        },
        "cockpit": cockpit_type_str,
        "armor": {
            **armor,
            "byArc": armor_by_arc,
            **({"paidTonnage": paid_armor_tonnage} if paid_armor_tonnage is not None else {}),
        },
        "equipment": equipment,
    }
    output.update(source_qualifiers)

    # Sub-type specific fields
    if sub_type == "AerospaceFighter":
        output["hasBombBay"] = has_bomb_bay
        output["bombCapacity"] = bomb_capacity
    elif sub_type in ("ConventionalFighter", "FixedWingSupport"):
        output["hasBombBay"] = has_bomb_bay
        output["bombCapacity"] = bomb_capacity
    elif sub_type == "SmallCraft":
        output["crew"] = crew
        output["passengers"] = passengers
        output["cargoCapacity"] = round(cargo_capacity, 2)
        output["escapePods"] = escape_pods
        output["lifeBoats"] = life_boats

    if mul_id is not None:
        output["mulId"] = mul_id
    if role:
        output["role"] = role
    if source:
        output["source"] = source
    output.update(parse_quirk_fields(tags))
    if fluff:
        output["fluff"] = fluff

    output.update(mixed_chassis_fields(tech_type_str, tags))
    return output


# ---------------------------------------------------------------------------
# Parity checks
# ---------------------------------------------------------------------------

PARITY_TARGETS = [
    # 10 canonical aerospace fighters with verified MUL tonnage ranges.
    {"chassis": "Shilone",     "model": "SL-17", "min_tons": 60,  "max_tons": 70},
    {"chassis": "Stuka",       "model": "",      "min_tons": 95,  "max_tons": 105},
    {"chassis": "Sparrowhawk", "model": "",      "min_tons": 25,  "max_tons": 35},
    {"chassis": "Firebird",    "model": "FR-1",  "min_tons": 40,  "max_tons": 50},
    {"chassis": "Sabre",       "model": "",      "min_tons": 20,  "max_tons": 30},
    {"chassis": "Sholagar",    "model": "",      "min_tons": 30,  "max_tons": 40},
    {"chassis": "Lucifer",     "model": "",      "min_tons": 60,  "max_tons": 70},
    {"chassis": "Slayer",      "model": "",      "min_tons": 75,  "max_tons": 85},
    {"chassis": "Hellcat",     "model": "",      "min_tons": 55,  "max_tons": 65},
    {"chassis": "Eagle",       "model": "",      "min_tons": 70,  "max_tons": 80},
]


def run_parity_checks(
    manifest: List[Dict[str, Any]],
    logger: logging.Logger,
) -> Tuple[int, List[Dict[str, Any]]]:
    """Returns (failures, parity_records). BV parity deferred to wave 5."""
    return run_manifest_range_parity(
        manifest,
        PARITY_TARGETS,
        logger,
        value_field="tonnage",
        min_target_key="min_tons",
        max_target_key="max_tons",
        expected_min_record_key="expected_min_tons",
        expected_max_record_key="expected_max_tons",
        actual_record_key="actual_tons",
        log_label="tonnage",
        index_overwrite=True,
    )


# ---------------------------------------------------------------------------
# Manifest
# ---------------------------------------------------------------------------

def build_manifest_entry(unit: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": unit["id"],
        "chassis": unit["chassis"],
        "model": unit["model"],
        "unitType": unit["unitType"],
        "subType": unit.get("subType"),
        "techBase": unit["techBase"],
        "era": unit["era"],
        "year": unit["year"],
        "tonnage": unit["tonnage"],
        "bv": None,
        "motionType": unit.get("motionType", "AERODYNE"),
        "role": unit.get("role"),
        "source": unit.get("source"),
        "mulId": unit.get("mulId"),
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> int:
    return run_blk_conversion(
        BlkConversionConfig(
            converter="blk_aerospace_converter",
            description="Convert BLK aerospace files to MekStation JSON",
            source_default=str(Path(default_mm_data_root()) / "mekfiles"),
            source_help="Path to mm-data mekfiles root (contains fighters/, convfighter/, smallcraft/, vehicles/)",
            output_default=str(Path(__file__).parent.parent.parent / "public/data/units/aerospace"),
            output_help="Output directory for aerospace JSON files",
            type_name="aerospace",
            parity_report_filename="blk-aerospace-parity.json",
            run_log_filename="blk-aerospace-run-log.json",
            convert_unit=convert_aerospace_blk,
            build_manifest_entry=build_manifest_entry,
            run_parity_checks=run_parity_checks,
            collect_files=lambda source, logger: collect_subdir_blk_files(
                source, logger, [*DEFAULT_SOURCE_SUBDIRS, "vehicles"]
            ),
            unsupported_unit_types=UNSUPPORTED_UNIT_TYPES,
        )
    )


if __name__ == "__main__":
    raise SystemExit(main())
