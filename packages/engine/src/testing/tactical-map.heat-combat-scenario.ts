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

export const tacticalMapHeatCombatTargetId = 'heat-target';
export const tacticalMapHeatCombatSelectedWeaponIds = ['medium-laser'];

const tacticalMapHeatAttackerHex = { q: 0, r: 0 } as const;
const tacticalMapHeatInterveningHex = { q: 1, r: 0 } as const;
const tacticalMapHeatTargetHex = { q: 2, r: 0 } as const;

export const tacticalMapHeatCombatHexTerrain: readonly IHexTerrain[] =
  clearTacticalMapTerrain(tacticalMapHexTerrain, [
    tacticalMapHeatAttackerHex,
    tacticalMapHeatInterveningHex,
    tacticalMapHeatTargetHex,
  ]);

function tacticalMapHeatCombatGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapHeatCombatHexTerrain, {
    missingHexLabel: 'tactical-map heat-combat fixture',
  });
}

const tacticalMapHeatAttackerState: IUnitGameState = createTacticalMapUnitState(
  {
    id: 'attacker',
    side: GameSide.Player,
    position: tacticalMapHeatAttackerHex,
    facing: Facing.Southeast,
    heat: 13,
    prone: false,
    shutdown: false,
    gunnery: 4,
  },
);

const tacticalMapHeatTargetState: IUnitGameState = createTacticalMapUnitState({
  id: tacticalMapHeatCombatTargetId,
  side: GameSide.Opponent,
  position: tacticalMapHeatTargetHex,
  facing: Facing.North,
  prone: false,
  shutdown: false,
});

export const tacticalMapHeatCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Overheated Shadow Hawk SHD-2H',
      designation: 'HOT',
      position: tacticalMapHeatAttackerHex,
    },
    {
      unitId: tacticalMapHeatCombatTargetId,
      name: 'Cool Locust LCT-1V',
      designation: 'COOL',
      position: tacticalMapHeatTargetHex,
    },
  );

export const tacticalMapHeatCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapHeatAttackerState,
    [tacticalMapHeatCombatTargetId]: tacticalMapHeatTargetState,
  },
};

const tacticalMapHeatCombatGridFixture = tacticalMapHeatCombatGrid();

export const tacticalMapHeatCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapHeatCombatTokens.find(
      (token) => token.unitId === 'attacker',
    )!,
    targetUnitId: tacticalMapHeatCombatTargetId,
    targetHex: tacticalMapHeatTargetHex,
    grid: tacticalMapHeatCombatGridFixture,
    tokens: tacticalMapHeatCombatTokens,
    weapons: tacticalMapSelectedWeapons(tacticalMapHeatCombatSelectedWeaponIds),
    combatState: tacticalMapHeatCombatState,
  });

export function tacticalMapHeatCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapHeatCombatTokens,
    combatState: tacticalMapHeatCombatState,
    targetId: tacticalMapHeatCombatTargetId,
    weaponIds: tacticalMapHeatCombatSelectedWeaponIds,
    grid: tacticalMapHeatCombatGridFixture,
  });
}
