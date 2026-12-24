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

/** Whether the equipment list holds an artillery weapon as a field gun. */
export function carriesFieldArtillery(equipment: unknown): boolean {
  if (!Array.isArray(equipment)) return false;
  return equipment.some(
    (item: { readonly id?: unknown; readonly location?: unknown }) =>
      item.location === FIELD_GUNS_LOCATION &&
      typeof item.id === 'string' &&
      isArtilleryEquipment(item.id),
  );
}

/**
 * MegaMek `TestInfantry.isFieldArtilleryType` (`TestInfantry.java:313-315`):
 * an `ArtilleryWeapon` or `ArtilleryCannonWeapon`. The equipment catalog marks
 * the registry's `weapons/artillery` entries (Thumper, Sniper, Long Tom) with
 * category `Artillery`, and the official Arrow IV and artillery cannons with
 * the `artillery` special.
 */
function isArtilleryEquipment(equipmentId: string): boolean {
  const entry = getEquipmentEntry(equipmentId);
  return (
    entry?.category === 'Artillery' ||
    entry?.special?.includes('artillery') === true
  );
}
