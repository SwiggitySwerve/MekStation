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

export const tacticalMapImmobileCombatTargetId = 'shutdown-target';
export const tacticalMapImmobileCombatSelectedWeaponIds = ['medium-laser'];

const tacticalMapImmobileAttackerHex = { q: 0, r: 0 } as const;
const tacticalMapImmobileInterveningHex = { q: 1, r: 0 } as const;
const tacticalMapImmobileTargetHex = { q: 2, r: 0 } as const;

export const tacticalMapImmobileCombatHexTerrain: readonly IHexTerrain[] =
  clearTacticalMapTerrain(tacticalMapHexTerrain, [
    tacticalMapImmobileAttackerHex,
    tacticalMapImmobileInterveningHex,
    tacticalMapImmobileTargetHex,
  ]);

function tacticalMapImmobileCombatGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapImmobileCombatHexTerrain, {
    missingHexLabel: 'tactical-map immobile-combat fixture',
  });
}

const tacticalMapImmobileAttackerState: IUnitGameState =
  createTacticalMapUnitState({
    id: 'attacker',
    side: GameSide.Player,
    position: tacticalMapImmobileAttackerHex,
    facing: Facing.Southeast,
    prone: false,
    shutdown: false,
    gunnery: 4,
  });

const tacticalMapImmobileTargetState: IUnitGameState =
  createTacticalMapUnitState({
    id: tacticalMapImmobileCombatTargetId,
    side: GameSide.Opponent,
    position: tacticalMapImmobileTargetHex,
    facing: Facing.North,
    prone: false,
    shutdown: true,
  });

export const tacticalMapImmobileCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Shadow Hawk SHD-2H',
      designation: 'SHD',
      position: tacticalMapImmobileAttackerHex,
    },
    {
      unitId: tacticalMapImmobileCombatTargetId,
      name: 'Shutdown Locust LCT-1V',
      designation: 'SDN',
      position: tacticalMapImmobileTargetHex,
    },
  );

export const tacticalMapImmobileCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapImmobileAttackerState,
    [tacticalMapImmobileCombatTargetId]: tacticalMapImmobileTargetState,
  },
};

const tacticalMapImmobileCombatGridFixture = tacticalMapImmobileCombatGrid();

export const tacticalMapImmobileCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapImmobileCombatTokens.find(
      (token) => token.unitId === 'attacker',
    )!,
    targetUnitId: tacticalMapImmobileCombatTargetId,
    targetHex: tacticalMapImmobileTargetHex,
    grid: tacticalMapImmobileCombatGridFixture,
    tokens: tacticalMapImmobileCombatTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapImmobileCombatSelectedWeaponIds,
    ),
    combatState: tacticalMapImmobileCombatState,
  });

export function tacticalMapImmobileCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapImmobileCombatTokens,
    combatState: tacticalMapImmobileCombatState,
    targetId: tacticalMapImmobileCombatTargetId,
    weaponIds: tacticalMapImmobileCombatSelectedWeaponIds,
    grid: tacticalMapImmobileCombatGridFixture,
  });
}
