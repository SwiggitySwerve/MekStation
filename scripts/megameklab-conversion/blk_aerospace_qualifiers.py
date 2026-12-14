"""Aerospace source facts; see VEHICLE_QUALIFIERS_RULES.md's aerospace section."""

from __future__ import annotations

from typing import Any, Dict, Optional

from blk_aerospace_tables import ARMOR_CODE_MAP, SC_ARMOR_CODE_MAP, SC_TYPES
from blk_common import get_string, map_armor_code
from blk_unit_fields import bar_armor_fields, parse_qualifier_number, parse_source_qualifiers

# MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
# BLKFixedWingSupportFile.java:108,132-147,170-172; BLKFile.java:527-529;
# TechRating.java:42-48,102-104 (valid indices A=0..F=5).
_FWS_TECH_RATING_FIELDS = (
    ('structural_tech_rating', 'structuralTechRating'),
    ('engine_tech_rating', 'engineTechRating'),
    ('armor_tech_rating', 'armorTechRating'),
)


def _find_tag_key(tags: Dict[str, Any], tag_name: str) -> Optional[str]:
    """BuildingBlock.java:148,773-779 matches BLK block names case-insensitively."""
    if tag_name in tags:
        return tag_name
    folded = tag_name.casefold()
    return next((key for key in tags if key.casefold() == folded), None)


def _parse_fws_qualifiers(tags: Dict[str, Any]) -> Dict[str, Any]:
    """Preserve explicit FixedWingSupport tech ratings and Omni fire-control weight."""
    result: Dict[str, Any] = {}
    for tag, field in _FWS_TECH_RATING_FIELDS:
        key = _find_tag_key(tags, tag)
        if key is None:
            continue
        if isinstance(tags[key], bool):
            raise ValueError(f'Invalid BLK {key}: {tags[key]!r}')
        value = parse_qualifier_number(tags, key, integer=True)
        if not 0 <= value <= 5:
            raise ValueError(f'Invalid BLK {key}: {tags[key]!r} (expected integer 0..5)')
        result[field] = value

    fire_con_key = _find_tag_key(tags, 'baseChassisFireConWeight')
    if fire_con_key is not None:
        if isinstance(tags[fire_con_key], bool):
            raise ValueError(f'Invalid BLK {fire_con_key}: {tags[fire_con_key]!r}')
        weight = parse_qualifier_number(tags, fire_con_key, integer=False)
        if weight < 0:
            raise ValueError(f'Invalid BLK {fire_con_key}: {tags[fire_con_key]!r} (expected >= 0)')
        result['baseChassisFireConWeight'] = 0.0 if weight == 0 else weight
    return result


def parse_aerospace_qualifiers(tags: Dict[str, Any]) -> Dict[str, Any]:
    """Preserve explicit facts without applying construction defaults."""
    result = parse_source_qualifiers(tags)
    if 'type' in tags:
        result['sourceTechType'] = get_string(tags, 'type')
    if 'omnipodheatsinks' in tags:
        result['omniPodHeatSinks'] = parse_qualifier_number(tags, 'omnipodheatsinks', integer=True)
    unit_type = get_string(tags, 'UnitType')
    if unit_type == 'FixedWingSupport':
        result.update(_parse_fws_qualifiers(tags))
    elif unit_type == 'ConvFighter' and _find_tag_key(tags, 'vstol') is not None:
        # BLKConvFighterFile.java:165-167 uses BuildingBlock.exists("vstol");
        # FixedWingSupport.java:141-143 derives VSTOL from VSTOLChassisMod instead.
        result['vstol'] = True
    return result


def parse_aerospace_armor(tags: Dict[str, Any], reads_bar_rating: bool = True) -> Dict[str, Any]:
    """Keep armor classification separate from original per-arc source codes."""
    code = parse_qualifier_number(tags, 'armor_type', integer=True) if 'armor_type' in tags else 0
    armor_map = SC_ARMOR_CODE_MAP if get_string(tags, 'UnitType') in SC_TYPES else ARMOR_CODE_MAP
    result: Dict[str, Any] = {'type': map_armor_code(code, armor_map), **bar_armor_fields(tags, code, reads_bar_rating)}
    type_by_arc = {
        tag[:-11].upper().replace(' ', '_'): parse_qualifier_number(tags, tag, integer=True)
        for tag in tags if tag.endswith('_armor_type')
    }
    if type_by_arc:
        # BLKAeroSpaceFighterFile.java:160-164 excludes the unarmored fuselage;
        # its raw -1 sentinel is preserved, not decoded as a usable armor type.
        for arc, arc_code in type_by_arc.items():
            if arc != 'FUSELAGE':
                map_armor_code(arc_code, ARMOR_CODE_MAP)
        result['typeByArc'] = type_by_arc
    return result
