import type {
  FiringArc,
  IAmmoSlotState,
  IUnitGameState,
} from '@/types/gameplay';

import { pilotClusterModifier } from '@/utils/gameplay/clusterWeapons/autocannonFire';
import {
  missileHitModifier,
  type IMissileShotContext,
} from '@/utils/gameplay/missileGuidance';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IWeapon } from '../../ai/types';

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
