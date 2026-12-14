"""Infantry armor kit source facts: MegaMek 48fcb2f6 MiscType.create*InfArmor.

Aliases share one kit record; do not infer kit properties from display names.
Damage divisors come from the generated Java registry (scripts/equipment-catalog).
"""
import json
from pathlib import Path

_REGISTRY = Path(__file__).resolve().parents[2] / 'public/data/equipment/official/miscellaneous/java-registry.json'
_DIVISORS = {item['name']: float(item['damageDivisor'])
             for item in json.loads(_REGISTRY.read_text(encoding='utf-8'))['items'] if 'damageDivisor' in item}
# Shared with the editor and BLK import. MiscType.java:2561-3899 at 48fcb2f64.
# Only the two deprecated entries (3684-3716) lack a generated divisor.
_KIT_FILE = Path(__file__).resolve().parents[2] / 'src/utils/construction/infantry/armorKitDefinitions.json'
_KITS = json.loads(_KIT_FILE.read_text(encoding='utf-8'))
ARMOR_KITS = {
    alias.lower(): (kit['name'], kit['legacyDivisor'] if 'legacyDivisor' in kit else _DIVISORS[kit['name']],
                    tuple(kit['flags']))
    for kit in _KITS for alias in [kit['name'], *kit['aliases']]
}


def kit_divisor(name):
    """Generated damage divisor of a Java kit name, or None."""
    kit = ARMOR_KITS.get(name.lower())
    return kit[1] if kit else None


def infantry_armor(legacy_kit, equipment, custom_divisor, custom_flags, augmentations, beast_divisor, custom_name=None):
    """BLKInfantryFile load order; ConvInfantry.calcDamageDivisor, without crew skill."""
    if legacy_kit is not None and legacy_kit.lower() not in ARMOR_KITS:
        raise ValueError(f"Unknown infantry armor kit: {legacy_kit!r}")
    # Legacy kit is equipped before Troopers Equipment; Java applies the first kit.
    names = ([legacy_kit] if legacy_kit is not None else []) + equipment
    kit = next((ARMOR_KITS[n.lower()] for n in names if n.lower() in ARMOR_KITS), None)
    divisor = kit[1] if kit else custom_divisor
    has_armor = kit is not None or custom_divisor != 1 or bool(custom_flags) or bool(custom_name)
    if not has_armor and 'tsm_implant' in augmentations:
        divisor = 0.5
    if divisor == 0.5 and 'dermal_camo_armor' in augmentations:
        divisor = 1.0
    if 'dermal_armor' in augmentations:
        divisor += 1
    return (kit[0] if kit else None), divisor * beast_divisor, list(kit[2] if kit else custom_flags)
