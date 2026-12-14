"""Shared field extraction helpers for BLK unit converters."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

from blk_common import (
    BLK_ARMOR_CODE_MAP,
    BLK_TECH_TYPES,
    get_string,
    map_armor_code,
    normalize_equipment_id,
    parse_number,
    validate_blk_tech_type,
)
from enum_mappings import map_chassis_tech_base
from enum_mapping_tables import BLK_ENGINE_SIDE, CLAN_TECH_LEVELS
from blk_vehicle_tables import BAR_ARMOR_CODES
from weapon_quirks import append_weapon_quirk

STANDARD_FLUFF_FIELDS = (
    "overview",
    "capabilities",
    "deployment",
    "history",
    "manufacturer",
    "primaryFactory",
)


def blk_mixed_chassis(tech_type: str) -> Optional[str]:
    """Chassis side of a validated BLK header if it is a qualified Mixed one, else None.

    BLK_TECH_TYPES owns accepted rules-level suffixes; the existing MTF decoder
    owns the chassis qualifier and tech-base mapping.
    """
    return map_chassis_tech_base(validate_blk_tech_type(tech_type).partition(')')[0] + ')')


# Pinned loaders that read the armor level through loadSVArmor (BLKFile.java:505-524): armor_tech_level only.
_SV_ARMOR_LOADERS = frozenset({'SupportTank', 'LargeSupportTank', 'SupportVTOL', 'FixedWingSupport'})

# MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 ArmorType.java:70-82,122-210 and EquipmentType.java:85-136:
# the exact set of EquipmentType.T_ARMOR_* codes that register two distinct IS and Clan ArmorType instances
# (ArmorType.of(code, false) != ArmorType.of(code, true)). Single-sided and TechBase.ALL codes have one instance.
# Non-BA pairs: 1 Ferro-Fibrous (:384,:422), 2 Reactive (:789,:822), 3 Reflective (:854,:887),
# 11 Ferro-Carbide (:1261,:1284), 12 Lamellor Ferro-Carbide (:1306,:1329), 13 Improved Ferro-Aluminum (:1213,:1240),
# 19 Ferro-Aluminum (:545,:572), 41 Standard Aerospace (:1170,:1192).
# BA pairs: 28 Standard (:1421,:1449), 31 Basic Stealth (:1564,:1588), 32 Standard Stealth (:1611,:1636),
# 33 Improved Stealth (:1661,:1686), 37 Reflective (:1786,:1811), 38 Reactive (:1735,:1760).
TWO_SIDED_BLK_ARMOR_CODES = frozenset({1, 2, 3, 11, 12, 13, 19, 28, 31, 32, 33, 37, 38, 41})

_PATCHWORK_LOCATION_SUFFIXES = ('_armor_type', '_armor_tech', '_armor_tech_level', '_barrating')


def _find_tag_key(tags: Dict[str, Any], tag_name: str) -> Optional[str]:
    """BuildingBlock.java:148,773-779 matches BLK block names case-insensitively."""
    if tag_name in tags:
        return tag_name
    folded = tag_name.casefold()
    return next((key for key in tags if key.casefold() == folded), None)


def _is_split_patchwork_armor(tags: Dict[str, Any]) -> bool:
    """True when tags declare patchwork armor (code 7) or per-location armor tags."""
    armor_key = _find_tag_key(tags, 'armor_type')
    if armor_key is not None and parse_qualifier_number(tags, armor_key, integer=True) == 7:
        return True
    return any(key.casefold().endswith(_PATCHWORK_LOCATION_SUFFIXES) for key in tags)


def _explicit_blk_armor_side(tags: Dict[str, Any]) -> Optional[str]:
    """Explicit armor side from the tag consumed by the unit's pinned BLK loader, or None if absent.

    Support loaders read only armor_tech_level (BLKFile.loadSVArmor:505-524).
    Combat/aerospace loaders read armor_tech_level, else legacy armor_tech
    (BLKFile.setArmorTechLevelFromDataFile:1950-1959). TechConstants.isClan:394-399
    (CLAN_TECH_LEVELS) maps the integer level to CLAN vs INNER_SPHERE.
    """
    keys = ('armor_tech_level',) if get_string(tags, 'UnitType') in _SV_ARMOR_LOADERS else ('armor_tech_level', 'armor_tech')
    key = next((found for name in keys if (found := _find_tag_key(tags, name)) is not None), None)
    if key is None:
        return None
    return 'CLAN' if parse_qualifier_number(tags, key, integer=True) in CLAN_TECH_LEVELS else 'INNER_SPHERE'


def _effective_blk_armor_code(tags: Dict[str, Any]) -> Optional[int]:
    """Effective EquipmentType.T_ARMOR_* code loaded by the unit's pinned BLK loader.

    - BLKSmallCraftFile.java:154-161 normalizes absent or 0 (T_ARMOR_STANDARD) to 41 (T_ARMOR_AEROSPACE).
    - BLKFile.loadSVArmor:501-525 uses armor_type if present, else svArmor(barrating) (43..51).
    - Combat/fighter loaders default absent armor_type to 0 (T_ARMOR_STANDARD).
    """
    unit_type = get_string(tags, 'UnitType')
    armor_key = _find_tag_key(tags, 'armor_type')
    if armor_key is not None:
        code = parse_qualifier_number(tags, armor_key, integer=True)
        return 41 if unit_type == 'SmallCraft' and code == 0 else code
    if unit_type == 'SmallCraft':
        return 41
    if unit_type in _SV_ARMOR_LOADERS:
        bar_key = _find_tag_key(tags, 'barrating')
        if bar_key is not None:
            rating = parse_qualifier_number(tags, bar_key, integer=True)
            if 2 <= rating <= 10:
                return BAR_ARMOR_CODES[rating - 2]
        return None
    return 0


def _pure_opposite_armor_side(tags: Dict[str, Any], unit_tech_base: str) -> Optional[str]:
    """Explicit opposite armor side for a pure-header BLK unit whose armor identity has two sides.

    MegaMek 48fcb2f64: ArmorType.java:70-82,122-210 (two-sided codes), BLKFile.java:501-525,1950-1959,
    BLKSmallCraftFile.java:154-163. Preserves pure same-side sparsity, ignores split patchwork, never
    invents a side for single-sided/side-neutral armor or unconsumed tags.
    """
    if _is_split_patchwork_armor(tags):
        return None
    explicit = _explicit_blk_armor_side(tags)
    if explicit is None or explicit == unit_tech_base:
        return None
    code = _effective_blk_armor_code(tags)
    return explicit if code in TWO_SIDED_BLK_ARMOR_CODES else None


def blk_component_tech_base_fields(tech_type: str, tags: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Single owner for BLK componentTechBases projection (vehicles, aerospace, infantry).

    BA uses clanChassis instead. Mixed headers emit chassis and (for vehicles/aerospace) armor side.
    Pure headers stay sparse unless an explicit consumed armor tech tag selects the opposite side
    of a genuinely two-sided BLK armor identity.
    """
    validated = validate_blk_tech_type(tech_type)
    chassis = blk_mixed_chassis(validated)
    if chassis:
        sides = {'chassis': chassis}
        armor = mixed_armor_side(tags, chassis) if tags is not None else None
        if armor:
            sides['armor'] = armor
        return {'componentTechBases': sides}
    if tags is None:
        return {}
    unit_tech_base = BLK_TECH_TYPES[validated][0]
    armor = _pure_opposite_armor_side(tags, unit_tech_base)
    return {'componentTechBases': {'armor': armor}} if armor else {}


def mixed_chassis_fields(tech_type: str, tags: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Project a validated BLK header and optional armor tags through the shared single owner."""
    return blk_component_tech_base_fields(tech_type, tags)


def mixed_armor_side(tags: Dict[str, Any], chassis: str) -> Optional[str]:
    """Armor side of a Mixed BLK unit, as the pinned loaders weigh it (MegaMek 48fcb2f64).

    The level comes from armor_tech_level, else the legacy armor_tech, else the unit's own level, which is
    the chassis side (BLKFile.setArmorTechLevelFromDataFile:1951-1958; BLKTankFile:283-304). Support
    vehicles read only armor_tech_level (BLKFile.loadSVArmor:505-524). ArmorType.forEntity:96-101 then picks
    the Clan type when TechConstants.isClan holds (CLAN_TECH_LEVELS). Patchwork armor has one level per
    location, so it has no single side and none is emitted.
    """
    if _is_split_patchwork_armor(tags):
        return None
    explicit = _explicit_blk_armor_side(tags)
    return chassis if explicit is None else explicit


def untagged_mixed_clan_engine(tags: Dict[str, Any]) -> Optional[bool]:
    """Resolved engine side of a Mixed unit without a clan_engine tag; None for a non-Mixed unit.

    The loader table (BLK_ENGINE_SIDE, the blkEngineSide key of mtf-component-vocabulary.json) is shared with
    blkEngineIdentity.ts and cites the pinned loaders.
    """
    tech_type = get_string(tags, 'type', 'Type')
    chassis = blk_mixed_chassis(tech_type) if tech_type else None
    if chassis is None:
        return None
    unit_type = get_string(tags, 'UnitType')
    if unit_type is None:
        return None  # no loader is known, so no engine side is stated
    side = BLK_ENGINE_SIDE.get(unit_type)
    if side is None:
        raise ValueError(f'No pinned engine-side rule for Mixed BLK UnitType {unit_type!r}')
    return side == 'chassis' and chassis == 'CLAN'


def parse_mul_id(tags: Dict[str, Any]) -> Optional[int]:
    raw = get_string(tags, "mul id:", "mulId")
    parsed = parse_number(raw) if raw else None
    return int(parsed) if parsed is not None else None


def parse_quirks(tags: Dict[str, Any]) -> List[str]:
    raw = get_string(tags, "quirks")
    return [q.strip() for q in raw.splitlines() if q.strip()] if raw else []


def parse_quirk_fields(tags: Dict[str, Any]) -> Dict[str, Any]:
    """BLKFile.java:218-230: retain both unit and mounted weapon metadata."""
    fields: Dict[str, Any] = {}
    quirks = parse_quirks(tags)
    if quirks:
        fields['quirks'] = quirks
    weapon_quirks: Dict[str, List[str]] = {}
    raw = get_string(tags, 'weaponQuirks')
    for entry in raw.splitlines() if raw else []:
        if entry.strip():
            append_weapon_quirk(weapon_quirks, entry)
    if weapon_quirks:
        fields['weaponQuirks'] = weapon_quirks
    return fields


def parse_fluff(tags: Dict[str, Any], *, include_system_manufacturers: bool = False) -> Dict[str, Any]:
    fluff: Dict[str, Any] = {}
    for field in STANDARD_FLUFF_FIELDS:
        value = get_string(tags, field)
        if value:
            fluff[field] = value

    if include_system_manufacturers:
        raw = get_string(tags, "systemManufacturers")
        system_manufacturers: Dict[str, str] = {}
        for line in raw.splitlines() if raw else []:
            if ":" in line:
                key, _, value = line.partition(":")
                system_manufacturers[key.strip()] = value.strip()
        if system_manufacturers:
            fluff["systemManufacturer"] = system_manufacturers
    return fluff


def parse_location_equipment(
    tags: Dict[str, Any],
    location_map: Dict[str, str],
) -> List[Dict[str, str]]:
    equipment: List[Dict[str, str]] = []
    for blk_tag, location in location_map.items():
        items = tags.get(blk_tag) or []
        if isinstance(items, str):
            items = [line.strip() for line in items.splitlines() if line.strip()]
        for item in items:
            if item:
                equipment.append({
                    "id": normalize_equipment_id(item),
                    "name": item,
                    "location": location,
                })
    return equipment


def parse_source_qualifiers(tags: Dict[str, Any]) -> Dict[str, Any]:
    """Shared explicit Omni, engine-tech and transporter source facts."""
    result: Dict[str, Any] = {}
    if 'omni' in tags:
        result['isOmni'] = True

    if 'clan_engine' in tags:
        raw = str(tags['clan_engine']).strip().lower()
        if raw not in ('true', 'false'):
            raise ValueError(f'Invalid BLK clan_engine: {tags["clan_engine"]!r}')
        result['clanEngine'] = raw == 'true'
    else:
        resolved = untagged_mixed_clan_engine(tags)
        if resolved is not None:
            result['clanEngine'] = resolved

    if 'transporters' in tags:
        result['transporters'] = [
            line.strip() for line in str(tags['transporters']).splitlines() if line.strip()
        ]
    return result


def bar_armor_fields(
    tags: Dict[str, Any], code: Optional[float], reads_bar_rating: bool = True
) -> Dict[str, Any]:
    """The one BAR armor rule for BLK converters (vehicles and aerospace).

    EquipmentType.java:128-136: codes 43..51 are BAR armor. The rating comes only from
    an explicit positive `barrating` tag (BLKFile.java:501-513). Without one a support
    vehicle's rating stays 0 (SupportTank.java:63,80), which is no valid rating, so none
    is emitted and none is inferred from the code. The material is priced
    independently (TestSupportVehicle.java:630-639, MegaMek 48fcb2f64).
    `reads_bar_rating=False` is for loaders that never read the tag.
    """
    # loadSVArmor reads an explicit rating independently of armor_type.
    fields: Dict[str, Any] = {"type": "BAR"} if code in BAR_ARMOR_CODES else {}
    rating = parse_number(get_string(tags, "barrating")) if reads_bar_rating else None
    if rating and rating > 0:
        fields["barRating"] = int(rating)
    if reads_bar_rating and code in BAR_ARMOR_CODES:
        material = BAR_ARMOR_CODES.index(code) + 2
        if material != fields.get("barRating"):
            fields["barMaterialRating"] = material
    return fields


def parse_qualifier_number(tags: Dict[str, Any], tag: str, *, integer: bool = False) -> float:
    """Parse a finite explicit numeric fact; do not default malformed tags."""
    try:
        value = float(tags[tag])
    except (TypeError, ValueError) as exc:
        raise ValueError(f'Invalid BLK {tag}: {tags[tag]!r}') from exc
    if not math.isfinite(value) or (integer and not value.is_integer()):
        raise ValueError(f'Invalid BLK {tag}: {tags[tag]!r}')
    return int(value) if integer else value


def vehicle_patchwork_armor_fields(tags: Dict[str, Any], locations: Dict[str, int], support: bool) -> Dict[str, Any]:
    """BLKTankFile.setupArmorTypeAndTechLevel / BLKFile.loadSVArmor facts."""
    types, bars = {}, {}
    for location in locations:
        name = location.replace('_', ' ').title()
        if 'TURRET_2' in locations and location in ('TURRET', 'TURRET_2'):
            name = 'Rear Turret' if location == 'TURRET' else 'Front Turret'
        if support and f'{name}_barrating' in tags:
            rating = parse_qualifier_number(tags, f'{name}_barrating', integer=True)
            if not 2 <= rating <= 10:
                raise ValueError(f'Invalid patchwork BAR: {rating}')
            types[location], bars[location] = BAR_ARMOR_CODES[rating - 2], rating
        else:
            type_tag = f'{name}_armor_type'
            # BLKTankFile.java:306-307 requires a type for every installed location.
            if type_tag not in tags:
                raise ValueError(f'Missing patchwork armor type for {name}: <{type_tag}>')
            code = parse_qualifier_number(tags, type_tag, integer=True)
            map_armor_code(code, BLK_ARMOR_CODE_MAP)
            types[location] = code
            if support:
                bars[location] = 10
    return {'typeByLocation': types, **({'barRatingByLocation': bars} if bars else {})}
