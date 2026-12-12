import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import { normalizedKey } from './CompendiumAdapter.fields';

/** MegaMek `Infantry.LOC_FIELD_GUNS` as the catalog writes it. */
const FIELD_GUNS_LOCATION = 'FIELD_GUNS';

/**
 * Whether the unit's turns cost no MP (MegaMek `TurnStep.java:76-79`):
 * BattleArmor always, conventional infantry unless they carry field
 * artillery.
 *
 * "Active" field artillery (`ConvInfantry.hasActiveFieldArtillery`,
 * `ConvInfantry.java:2148`) is an artillery weapon in the field-gun location
 * (`isFieldWeapon`, `:2066-2068`) that is not destroyed (`activeFieldWeapons`,
 * `:2052-2054`). The pin destroys it once too few troopers are left to crew it
 * (`damageFieldWeapons`, `:2640-2649`). Session state carries no field-gun
 * damage for catalog infantry, so a carried artillery gun counts as active
 * for the whole game.
 */
export function turnsAreFreeFromUnitData(
  unitData: Record<string, unknown>,
): boolean {
  const unitType = normalizedKey(unitData.unitType);
  if (unitType === 'battlearmor') return true;
  if (unitType !== 'infantry') return false;
  return !carriesFieldArtillery(unitData.equipment);
}

function carriesFieldArtillery(equipment: unknown): boolean {
  if (!Array.isArray(equipment)) return false;
  return equipment.some(
    (item: { readonly id?: unknown; readonly location?: unknown }) =>
      item.location === FIELD_GUNS_LOCATION &&
      typeof item.id === 'string' &&
      isArtilleryEquipment(item.id),
  );
}

/**
 * The catalog entries of every concrete `ArtilleryWeapon` and
 * `ArtilleryCannonWeapon` class at the pin (48fcb2f64), keyed by exact entry
 * id. Mech mortars (`MekMortarWeapon extends AmmoWeapon`) and artillery ammo
 * are not artillery weapons. `BombArrowIV` has no catalog entry.
 */
const FIELD_ARTILLERY_ENTRY_IDS: ReadonlySet<string> = new Set([
  'arrow-iv-launcher', // ISArrowIV
  'clan-arrow-iv-launcher', // CLArrowIV
  'prototypearrowiv-registry', // PrototypeArrowIV
  'issniper-registry', // Sniper
  'isthumper-registry', // Thumper
  'islongtom-registry', // LongTom
  'isprimitivelongtom-registry', // ISLongTomPrimitive
  'cruisemissile50', // ISCruiseMissile50
  'cruisemissile70', // ISCruiseMissile70
  'cruisemissile90', // ISCruiseMissile90
  'cruisemissile120', // ISCruiseMissile120
  'isbatubeartillery-registry', // ISBATubeArtillery
  'sniper-cannon', // SniperCannon (ArtilleryCannonWeapon)
  'thumper-cannon', // ThumperCannon (ArtilleryCannonWeapon)
  'long-tom', // LongTomCannon (ArtilleryCannonWeapon)
]);

/**
 * MegaMek `TestInfantry.isFieldArtilleryType` (`TestInfantry.java:313-315`):
 * an `ArtilleryWeapon` or `ArtilleryCannonWeapon`, by exact catalog identity.
 */
function isArtilleryEquipment(equipmentId: string): boolean {
  const entry = getEquipmentEntry(equipmentId);
  return entry !== undefined && FIELD_ARTILLERY_ENTRY_IDS.has(entry.id);
}
