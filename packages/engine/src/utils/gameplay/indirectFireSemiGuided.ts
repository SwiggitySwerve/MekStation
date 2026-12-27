import type { IAmmoSlotState } from '@/types/gameplay';

import type {
  ITargetStatusFlags,
  IWeaponEquipmentFlags,
} from './specialWeaponMechanics';

import { findAvailableAmmoBin } from './ammoTracking/state';
import {
  isSemiGuidedLRM,
  isTargetTAGDesignated,
} from './specialWeaponMechanics';
import { weaponTypeText } from './weaponTypeText';

function isSemiGuidedBin(
  bin: Pick<IAmmoSlotState, 'munition' | 'weaponType'>,
): boolean {
  return bin.munition === 'semi-guided' || isSemiGuidedLRM(bin.weaponType);
}

/**
 * Whether this launcher fires semi-guided rounds: the bin it draws from says so,
 * or its own name does.
 */
export function loadedSemiGuided(
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
  weapon: { readonly id: string; readonly name?: string },
  ammoWeaponType?: string,
): boolean {
  const name = weaponTypeText(weapon.id, weapon.name);
  if (isSemiGuidedLRM(name)) return true;
  // The bin it draws from is one of these, so most units need no search.
  if (!ammoState || !Object.values(ammoState).some(isSemiGuidedBin))
    return false;
  const bin = findAvailableAmmoBin(
    ammoState,
    ammoWeaponType ?? name,
    weapon.id,
  );
  return bin !== null && isSemiGuidedBin(bin);
}

/** Semi-guided LRM resolution context */
export interface ISemiGuidedContext {
  /** Weapon ID */
  readonly weaponId: string;
  readonly weaponName?: string;
  /** Weapon equipment flags */
  readonly equipment: IWeaponEquipmentFlags;
  /** Target status flags (TAG designation) */
  readonly targetStatus: ITargetStatusFlags;
}

function isSemiGuidedContext(context: ISemiGuidedContext): boolean {
  return (
    isSemiGuidedLRM(weaponTypeText(context.weaponId, context.weaponName)) ||
    context.equipment.isSemiGuided === true
  );
}

/**
 * Whether a semi-guided LRM follows a TAG mark, which takes the indirect fire
 * penalty off; without one it fires as a standard LRM. ECM does not cancel a
 * TAG mark (TAGHandler.java:61-92, MegaMek 48fcb2f64a1b).
 */
export function resolveSemiGuidedLRM(context: ISemiGuidedContext): boolean {
  return (
    isSemiGuidedContext(context) && isTargetTAGDesignated(context.targetStatus)
  );
}
