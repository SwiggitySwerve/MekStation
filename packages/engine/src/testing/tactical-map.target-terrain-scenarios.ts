import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type { IGameState, IUnitGameState, IUnitToken } from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';

import { tacticalMapCombatProjection } from './tactical-map.arc-scenario-helpers';
import {
  tacticalMapCombatGrid,
  tacticalMapCombatSession,
  tacticalMapOutOfRangeAttacker,
  tacticalMapSelectedWeapons,
  tacticalMapWeaponsByUnit,
} from './tactical-map.combat-scenarios.core';
import {
  createTacticalMapGameState,
  createTacticalMapMechToken,
  createTacticalMapUnitState,
} from './tactical-map.fixture-helpers';
import {
  tacticalMapCombatState,
  tacticalMapTokens,
} from './tactical-map.fixtures';

export const tacticalMapTargetTerrainModifierTargetId = 'woods-target';
export const tacticalMapTargetTerrainModifierTargetHex = {
  q: 0,
  r: 1,
} as const;
export const tacticalMapTargetTerrainModifierSelectedWeaponIds = [
  'medium-laser',
];

const tacticalMapTargetTerrainModifierTargetState: IUnitGameState =
  createTacticalMapUnitState({
    id: tacticalMapTargetTerrainModifierTargetId,
    side: GameSide.Opponent,
    position: tacticalMapTargetTerrainModifierTargetHex,
    facing: Facing.Southwest,
    prone: false,
    shutdown: false,
    hasRetreated: false,
    gunnery: 4,
  });

const tacticalMapTargetTerrainModifierTargetToken: IUnitToken =
  createTacticalMapMechToken({
    unitId: tacticalMapTargetTerrainModifierTargetId,
    name: 'Panther PNT-9R',
    designation: 'PNT',
    position: tacticalMapTargetTerrainModifierTargetHex,
    isActiveTarget: true,
  });

export const tacticalMapTargetTerrainModifierTokens: readonly IUnitToken[] = [
  ...tacticalMapTokens,
  tacticalMapTargetTerrainModifierTargetToken,
];

export const tacticalMapTargetTerrainModifierCombatState: IGameState =
  createTacticalMapGameState({
    units: {
      ...tacticalMapCombatState.units,
      [tacticalMapTargetTerrainModifierTargetId]:
        tacticalMapTargetTerrainModifierTargetState,
    },
  });

const tacticalMapTargetTerrainGrid = tacticalMapCombatGrid();

export const tacticalMapTargetTerrainModifierCombatProjection =
  tacticalMapCombatProjection({
    attacker: tacticalMapOutOfRangeAttacker,
    targetUnitId: tacticalMapTargetTerrainModifierTargetId,
    targetHex: tacticalMapTargetTerrainModifierTargetHex,
    grid: tacticalMapTargetTerrainGrid,
    tokens: tacticalMapTargetTerrainModifierTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapTargetTerrainModifierSelectedWeaponIds,
    ),
    combatState: tacticalMapTargetTerrainModifierCombatState,
    missingProjectionLabel: 'target-terrain',
  });

export function tacticalMapTargetTerrainModifierCommitInput(): IApplyAttackInput {
  return {
    session: tacticalMapCombatSession({
      tokens: tacticalMapTargetTerrainModifierTokens,
      combatState: tacticalMapTargetTerrainModifierCombatState,
    }),
    weaponsByUnit: tacticalMapWeaponsByUnit(),
    attackerId: 'attacker',
    targetId: tacticalMapTargetTerrainModifierTargetId,
    weaponIds: tacticalMapTargetTerrainModifierSelectedWeaponIds,
    grid: tacticalMapTargetTerrainGrid,
  };
}
