import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type {
  ICombatRangeHex,
  IGameState,
  IHexGrid,
  IHexTerrain,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';

import { tacticalMapCombatProjection } from './tactical-map.arc-scenario-helpers';
import {
  tacticalMapAttackCommitInput,
  tacticalMapDuelTokens,
  tacticalMapSelectedWeapons,
} from './tactical-map.combat-scenarios';
import {
  clearTacticalMapTerrain,
  createTacticalMapTerrainGrid,
  createTacticalMapUnitState,
} from './tactical-map.fixture-helpers';
import {
  tacticalMapCombatState,
  tacticalMapHexTerrain,
} from './tactical-map.fixtures';

export const tacticalMapProneCombatTargetId = 'prone-target';
export const tacticalMapProneCombatSelectedWeaponIds = ['medium-laser'];

const tacticalMapProneAttackerHex = { q: 0, r: 0 } as const;
const tacticalMapProneInterveningHex = { q: 1, r: 0 } as const;
const tacticalMapProneTargetHex = { q: 2, r: 0 } as const;

export const tacticalMapProneCombatHexTerrain: readonly IHexTerrain[] =
  clearTacticalMapTerrain(tacticalMapHexTerrain, [
    tacticalMapProneAttackerHex,
    tacticalMapProneInterveningHex,
    tacticalMapProneTargetHex,
  ]);

function tacticalMapProneCombatGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapProneCombatHexTerrain, {
    missingHexLabel: 'tactical-map prone-combat fixture',
  });
}

const tacticalMapProneAttackerState: IUnitGameState =
  createTacticalMapUnitState({
    id: 'attacker',
    side: GameSide.Player,
    position: tacticalMapProneAttackerHex,
    facing: Facing.Southeast,
    prone: true,
    gunnery: 4,
  });

const tacticalMapProneTargetState: IUnitGameState = createTacticalMapUnitState({
  id: tacticalMapProneCombatTargetId,
  side: GameSide.Opponent,
  position: tacticalMapProneTargetHex,
  facing: Facing.North,
  prone: true,
});

export const tacticalMapProneCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Prone Shadow Hawk SHD-2H',
      designation: 'PRN',
      position: tacticalMapProneAttackerHex,
    },
    {
      unitId: tacticalMapProneCombatTargetId,
      name: 'Prone Locust LCT-1V',
      designation: 'P-LCT',
      position: tacticalMapProneTargetHex,
    },
  );

export const tacticalMapProneCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapProneAttackerState,
    [tacticalMapProneCombatTargetId]: tacticalMapProneTargetState,
  },
};

export const tacticalMapProneCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapProneCombatTokens.find(
      (token) => token.unitId === 'attacker',
    )!,
    targetUnitId: tacticalMapProneCombatTargetId,
    targetHex: tacticalMapProneTargetHex,
    grid: tacticalMapProneCombatGrid(),
    tokens: tacticalMapProneCombatTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapProneCombatSelectedWeaponIds,
    ),
    combatState: tacticalMapProneCombatState,
  });

export function tacticalMapProneCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapProneCombatTokens,
    combatState: tacticalMapProneCombatState,
    targetId: tacticalMapProneCombatTargetId,
    weaponIds: tacticalMapProneCombatSelectedWeaponIds,
    grid: tacticalMapProneCombatGrid(),
  });
}
