import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type { IGameState, IUnitToken } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';

import { tacticalMapCombatProjection } from './tactical-map.arc-scenario-helpers';
import {
  tacticalMapAttackCommitInput,
  tacticalMapCombatGrid,
  tacticalMapSelectedWeapons,
} from './tactical-map.combat-scenarios';
import {
  createTacticalMapGameStateForTokens,
  createTacticalMapMechToken,
  createTacticalMapPlayerMechToken,
} from './tactical-map.fixture-helpers';

export const tacticalMapSameHexTargetId = 'same-hex-target';
export const tacticalMapSameHexTargetHex = { q: 0, r: 0 } as const;
export const tacticalMapSameHexSelectedWeaponIds = ['medium-laser'];

export const tacticalMapSameHexTokens: readonly [IUnitToken, ...IUnitToken[]] =
  [
    createTacticalMapPlayerMechToken({
      unitId: 'attacker',
      name: 'Shadow Hawk SHD-2H',
      designation: 'SHD',
      position: tacticalMapSameHexTargetHex,
      facing: Facing.North,
    }),
    createTacticalMapMechToken({
      unitId: tacticalMapSameHexTargetId,
      name: 'Same Hex Target',
      designation: 'SHT',
      position: tacticalMapSameHexTargetHex,
      facing: Facing.South,
      isActiveTarget: true,
    }),
  ];

export const tacticalMapSameHexCombatState: IGameState =
  createTacticalMapGameStateForTokens(tacticalMapSameHexTokens);

const tacticalMapSameHexGrid = tacticalMapCombatGrid();

export const tacticalMapSameHexCombatProjection = tacticalMapCombatProjection({
  attacker: tacticalMapSameHexTokens[0],
  targetUnitId: tacticalMapSameHexTargetId,
  targetHex: tacticalMapSameHexTargetHex,
  grid: tacticalMapSameHexGrid,
  tokens: tacticalMapSameHexTokens,
  weapons: tacticalMapSelectedWeapons(tacticalMapSameHexSelectedWeaponIds),
  combatState: tacticalMapSameHexCombatState,
});

export function tacticalMapSameHexCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapSameHexTokens,
    combatState: tacticalMapSameHexCombatState,
    targetId: tacticalMapSameHexTargetId,
    weaponIds: tacticalMapSameHexSelectedWeaponIds,
    grid: tacticalMapSameHexGrid,
  });
}
