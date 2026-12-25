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

/** Semi-guided LRM resolution result */
export interface ISemiGuidedResult {
  /** Whether semi-guided mode is active */
  readonly isSemiGuided: boolean;
  /** Whether TAG is active on target */
  readonly tagActive: boolean;
  /** Whether to use standard to-hit (TAG active) vs normal LRM */
  readonly useStandardToHit: boolean;
  /** Description of resolution mode */
  readonly description: string;
}

function isSemiGuidedContext(context: ISemiGuidedContext): boolean {
  return (
    isSemiGuidedLRM(weaponTypeText(context.weaponId, context.weaponName)) ||
    context.equipment.isSemiGuided === true
  );
}

/**
 * Resolve semi-guided LRM behavior.
 *
 * Semi-guided LRMs against TAG-designated targets:
 * - Use standard to-hit (no indirect fire penalty when TAG active)
 * - ECM does not cancel a TAG mark (TAGHandler.java:61-92, MegaMek
 *   48fcb2f64a1b)
 *
 * Without TAG designation, semi-guided LRMs fire as standard LRMs.
 */
export function resolveSemiGuidedLRM(
  context: ISemiGuidedContext,
): ISemiGuidedResult {
  if (!isSemiGuidedContext(context)) {
    return {
      isSemiGuided: false,
      tagActive: false,
      useStandardToHit: false,
      description: 'Not a semi-guided LRM',
    };
  }

  const tagActive = isTargetTAGDesignated(context.targetStatus);

  if (tagActive) {
    return {
      isSemiGuided: true,
      tagActive: true,
      useStandardToHit: true,
      description:
        'Semi-guided LRM with active TAG: standard to-hit (no indirect penalty)',
    };
  }

  return {
    isSemiGuided: true,
    tagActive: false,
    useStandardToHit: false,
    description:
      'Semi-guided LRM without TAG: fires as standard LRM with normal modifiers',
  };
}
