/**
 * buildInfantryUnitObject — infantry store → record-sheet unit object
 *
 * Pure builder mapping the infantry store's fields onto the
 * `IInfantryRecordSheetUnitInput` shape consumed by
 * `RecordSheetService.extractData`. The `unitType` hint resolves via
 * `dispatchTargetFromUnit` to the `'infantry'` dispatch kind.
 */

import type { IInfantryRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { InfantryState } from '@/unit-editor/infantryState';

import {
  calculateInfantryTransportWeight,
  isInfantryBVWeaponError,
} from '@/unit-editor/infantryState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { resolveEffectiveInfantryMotion } from '@/utils/construction/infantry/infantryMotionFacts';
import {
  infantryEditedEquipment,
  isInfantrySourceAmmo,
  unknownFieldGunInstallations,
} from '@/utils/construction/infantry/infantrySourceMounts';
import { platoonMovement } from '@/utils/construction/infantry/libraryMapping';
import { mountedSourceQuirks } from '@/utils/serialization/designQuirks';
import { smallUnitQuirks } from '@/utils/serialization/smallUnitQuirks';

import { buildRecordSheetUnitIdentity } from '../preview/recordSheetUnitIdentity';

/**
 * Build the discriminated infantry unit object for the record-sheet service.
 *
 * The editor state supplies nominal BV and carrying/transport tonnage through
 * their pinned owners. Composition, weapons and field guns pass through by
 * name / id.
 *
 * A weapon BV cannot price leaves BV unavailable: the sheet still renders,
 * prints 'BV unavailable' and marks the weapon the extractor cannot resolve.
 */
export function buildInfantryUnitObject(
  source: InfantryState,
): IInfantryRecordSheetUnitInput {
  const bv = infantryBV(source);
  const motion = resolveEffectiveInfantryMotion(source);
  const points = platoonMovement(source);
  return {
    ...buildRecordSheetUnitIdentity({
      ...source,
      source,
      tonnage: calculateInfantryTransportWeight(source),
    }),
    ...mountedSourceQuirks(smallUnitQuirks(source), source.fieldGuns),
    battleValue: bv?.final,
    // Dispatch hint — resolves to the 'infantry' kind.
    unitType: 'infantry',
    platoonComposition: source.platoonComposition,
    infantryMotive: String(source.infantryMotive),
    movement: motion.ok
      ? {
          declaration: motion.motiveType,
          groundMP: points.groundMP,
          jumpMP: points.jumpMP,
          umuMP: points.umuMP,
        }
      : undefined,
    armorKit: String(source.armorKit),
    primaryWeapon: source.primaryWeapon,
    primaryWeaponId: source.primaryWeaponId,
    secondaryWeapon: source.secondaryWeapon,
    secondaryWeaponId: source.secondaryWeaponId,
    secondaryWeaponCount: source.secondaryWeaponCount,
    fieldGuns: [
      ...source.fieldGuns,
      // A gun the catalog lacks prints by name, without figures. Its bins are
      // no guns.
      ...unknownFieldGunInstallations(source.mountedInstallations)
        .filter(({ name }) => !/ammo/i.test(name))
        .map(({ name }) => ({ name, weaponId: name })),
    ],
    fieldGunBins: infantryEditedEquipment(source, source.fieldGuns)
      .filter(
        (row) => row.location === 'FIELD_GUNS' && isInfantrySourceAmmo(row),
      )
      .map((row) => row.name ?? row.id),
    specialization: String(source.specialization),
    hasAntiMechTraining: source.hasAntiMechTraining,
  };
}

function infantryBV(source: InfantryState) {
  try {
    const bv = calculateBattleValueForUnit({
      unitType: source.unitType,
      editorState: source,
    });
    if (bv.kind !== 'infantry') throw new TypeError('Expected infantry BV');
    return bv.breakdown;
  } catch (error) {
    if (isInfantryBVWeaponError(error)) return undefined;
    throw error;
  }
}
