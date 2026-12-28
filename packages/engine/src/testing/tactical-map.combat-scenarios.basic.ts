import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type { IWeaponStatus } from '@/types/gameplay';

import { FiringArc } from '@/types/gameplay';

import { tacticalMapCombatProjection } from './tactical-map.arc-scenario-helpers';
import {
  tacticalMapAttackCommitInput,
  tacticalMapOutOfRangeAttacker,
  tacticalMapOutOfRangeGrid,
  tacticalMapSelectedWeapons,
} from './tactical-map.combat-scenarios.core';
import {
  tacticalMapCombatState,
  tacticalMapOutOfRangeSelectedWeaponIds,
  tacticalMapSelectedWeaponIds,
  tacticalMapTokens,
} from './tactical-map.fixtures';

const tacticalMapMediumRangeTargetId = 'medium-target';
const tacticalMapMediumRangeTargetHex = { q: 1, r: 2 } as const;
const tacticalMapMinimumRangeTargetId = 'occluded';
const tacticalMapMinimumRangeTargetHex = { q: 0, r: 0 } as const;
const tacticalMapOutOfRangeTargetId = 'medium-target';
const tacticalMapOutOfRangeTargetHex = { q: 1, r: 2 } as const;
const tacticalMapBlockedLosTargetId = 'blocked-target';
const tacticalMapBlockedLosTargetHex = { q: 2, r: 0 } as const;

export const tacticalMapOutOfAmmoTargetId = tacticalMapOutOfRangeTargetId;
export const tacticalMapOutOfAmmoSelectedWeaponIds = ['dry-ac-5'];
export const tacticalMapOutOfAmmoUnitWeapons: Record<
  string,
  readonly IWeaponStatus[]
> = {
  attacker: [
    {
      id: 'dry-ac-5',
      name: 'AC/5',
      location: 'right_torso',
      mountingArc: FiringArc.Front,
      mountingArcs: [
        FiringArc.Front,
        FiringArc.Left,
        FiringArc.Right,
        FiringArc.Rear,
      ],
      destroyed: false,
      firedThisTurn: false,
      heat: 1,
      damage: 5,
      ranges: { short: 3, medium: 6, long: 9 },
      ammoRemaining: 0,
    },
  ],
};

export const tacticalMapMediumRangeCombatProjection =
  tacticalMapCombatProjection({
    attacker: tacticalMapOutOfRangeAttacker,
    targetUnitId: tacticalMapMediumRangeTargetId,
    targetHex: tacticalMapMediumRangeTargetHex,
    grid: tacticalMapOutOfRangeGrid,
    tokens: tacticalMapTokens,
    weapons: tacticalMapSelectedWeapons(tacticalMapSelectedWeaponIds),
    combatState: tacticalMapCombatState,
  });

export const tacticalMapMinimumRangeCombatProjection =
  tacticalMapCombatProjection({
    attacker: tacticalMapOutOfRangeAttacker,
    targetUnitId: tacticalMapMinimumRangeTargetId,
    targetHex: tacticalMapMinimumRangeTargetHex,
    grid: tacticalMapOutOfRangeGrid,
    tokens: tacticalMapTokens,
    weapons: tacticalMapSelectedWeapons(tacticalMapSelectedWeaponIds),
    combatState: tacticalMapCombatState,
  });

export const tacticalMapOutOfRangeCombatProjection =
  tacticalMapCombatProjection({
    attacker: tacticalMapOutOfRangeAttacker,
    targetUnitId: tacticalMapOutOfRangeTargetId,
    targetHex: tacticalMapOutOfRangeTargetHex,
    grid: tacticalMapOutOfRangeGrid,
    tokens: tacticalMapTokens,
    weapons: tacticalMapSelectedWeapons(tacticalMapOutOfRangeSelectedWeaponIds),
    combatState: tacticalMapCombatState,
  });

export const tacticalMapBlockedLosCombatProjection =
  tacticalMapCombatProjection({
    attacker: tacticalMapOutOfRangeAttacker,
    targetUnitId: tacticalMapBlockedLosTargetId,
    targetHex: tacticalMapBlockedLosTargetHex,
    grid: tacticalMapOutOfRangeGrid,
    tokens: tacticalMapTokens,
    weapons: tacticalMapSelectedWeapons(tacticalMapSelectedWeaponIds),
    combatState: tacticalMapCombatState,
  });

export function tacticalMapMediumRangeCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    targetId: tacticalMapMediumRangeTargetId,
    weaponIds: tacticalMapSelectedWeaponIds,
    grid: tacticalMapOutOfRangeGrid,
  });
}

export function tacticalMapBlockedLosCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    targetId: tacticalMapBlockedLosTargetId,
    weaponIds: tacticalMapSelectedWeaponIds,
    grid: tacticalMapOutOfRangeGrid,
  });
}

export function tacticalMapMinimumRangeCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    targetId: tacticalMapMinimumRangeTargetId,
    weaponIds: tacticalMapSelectedWeaponIds,
    grid: tacticalMapOutOfRangeGrid,
  });
}

export function tacticalMapOutOfRangeCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    targetId: tacticalMapOutOfRangeTargetId,
    weaponIds: tacticalMapOutOfRangeSelectedWeaponIds,
    grid: tacticalMapOutOfRangeGrid,
  });
}
