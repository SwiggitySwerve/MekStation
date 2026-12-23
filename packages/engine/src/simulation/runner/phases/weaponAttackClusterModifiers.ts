import type {
  FiringArc,
  IAmmoSlotState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  missileHitModifier,
  type IMissileShotContext,
} from '@/utils/gameplay/missileGuidance';
import {
  getLowProfileClusterModifier,
  getPilotClusterModifier,
} from '@/utils/gameplay/specialWeaponMechanics';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IWeapon } from '../../ai/types';

import { weaponTypeFromMountId } from './weaponAttackHelpers';

export interface IMissileClusterModifierContext extends IMissileShotContext {
  readonly attackRange?: number;
  readonly incomingAttackArc?: FiringArc;
  readonly targetWeapons?: readonly IWeapon[];
  readonly targetAmmoState?: Record<string, IAmmoSlotState>;
  readonly targetState?: IUnitGameState;
  readonly unavailableAMSWeaponIds?: readonly string[];
  readonly selectedAMSWeaponId?: string;
  readonly optionalRules?: readonly string[];
}

export function pilotClusterModifier(
  weapon: IWeapon,
  context: IMissileClusterModifierContext | undefined,
): number {
  return getPilotClusterModifier({
    abilities: context?.attackerAbilities,
    designatedClusterWeaponType: context?.designatedClusterWeaponType,
    weaponId: weaponTypeFromMountId(weapon.id),
    weaponName: weapon.name,
    range: context?.attackRange,
    shortRange: weapon.shortRange,
    mediumRange: weapon.mediumRange,
  });
}

export function lowProfileClusterModifier(
  context: IMissileClusterModifierContext | undefined,
): number {
  return getLowProfileClusterModifier({
    lowProfile: context?.targetLowProfile,
    attackRoll: context?.attackRoll,
    toHitNumber: context?.toHitNumber,
  });
}

export function missileClusterModifier(options: {
  readonly weapon: IWeapon;
  readonly context?: IMissileClusterModifierContext;
}): number {
  const { context, weapon } = options;
  return missileHitModifier(
    weaponTypeText(weapon.id, weapon.name),
    weapon,
    context,
    pilotClusterModifier(weapon, context),
  );
}
