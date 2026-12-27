import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type {
  ICombatRangeHex,
  IGameState,
  IHexGrid,
  IHexTerrain,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import { Facing, GameSide, MovementType } from '@/types/gameplay';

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

export const tacticalMapMovementCombatTargetId = 'moving-target';
export const tacticalMapMovementCombatSelectedWeaponIds = ['medium-laser'];
export const tacticalMapWalkCombatTargetId = 'walking-target';
export const tacticalMapWalkCombatSelectedWeaponIds =
  tacticalMapMovementCombatSelectedWeaponIds;
export const tacticalMapJumpCombatTargetId = 'jumping-target';
export const tacticalMapJumpCombatSelectedWeaponIds =
  tacticalMapMovementCombatSelectedWeaponIds;

const tacticalMapMovementAttackerHex = { q: 0, r: 0 } as const;
const tacticalMapMovementInterveningHex = { q: 1, r: 0 } as const;
const tacticalMapMovementTargetHex = { q: 2, r: 0 } as const;

export const tacticalMapMovementCombatHexTerrain: readonly IHexTerrain[] =
  clearTacticalMapTerrain(tacticalMapHexTerrain, [
    tacticalMapMovementAttackerHex,
    tacticalMapMovementInterveningHex,
    tacticalMapMovementTargetHex,
  ]);

function tacticalMapMovementCombatGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapMovementCombatHexTerrain, {
    missingHexLabel: 'tactical-map movement-combat fixture',
  });
}

const tacticalMapMovementAttackerState: IUnitGameState =
  createTacticalMapUnitState({
    id: 'attacker',
    side: GameSide.Player,
    position: tacticalMapMovementAttackerHex,
    facing: Facing.Southeast,
    movementThisTurn: MovementType.Run,
    hexesMovedThisTurn: 4,
    prone: false,
    shutdown: false,
    gunnery: 4,
  });

const tacticalMapMovementTargetState: IUnitGameState =
  createTacticalMapUnitState({
    id: tacticalMapMovementCombatTargetId,
    side: GameSide.Opponent,
    position: tacticalMapMovementTargetHex,
    facing: Facing.North,
    movementThisTurn: MovementType.Run,
    hexesMovedThisTurn: 5,
    prone: false,
    shutdown: false,
  });

const tacticalMapWalkAttackerState: IUnitGameState = {
  ...tacticalMapMovementAttackerState,
  movementThisTurn: MovementType.Walk,
  hexesMovedThisTurn: 3,
};

const tacticalMapWalkTargetState: IUnitGameState = {
  ...tacticalMapMovementTargetState,
  id: tacticalMapWalkCombatTargetId,
  movementThisTurn: MovementType.Walk,
  hexesMovedThisTurn: 3,
};

const tacticalMapJumpAttackerState: IUnitGameState = {
  ...tacticalMapMovementAttackerState,
  movementThisTurn: MovementType.Jump,
  hexesMovedThisTurn: 4,
};

const tacticalMapJumpTargetState: IUnitGameState = {
  ...tacticalMapMovementTargetState,
  id: tacticalMapJumpCombatTargetId,
  movementThisTurn: MovementType.Jump,
  hexesMovedThisTurn: 7,
};

export const tacticalMapMovementCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Running Shadow Hawk SHD-2H',
      designation: 'RUN',
      position: tacticalMapMovementAttackerHex,
    },
    {
      unitId: tacticalMapMovementCombatTargetId,
      name: 'Moving Locust LCT-1V',
      designation: 'TMM',
      position: tacticalMapMovementTargetHex,
    },
  );

export const tacticalMapWalkCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Walking Shadow Hawk SHD-2H',
      designation: 'WLK',
      position: tacticalMapMovementAttackerHex,
    },
    {
      unitId: tacticalMapWalkCombatTargetId,
      name: 'Walking Locust LCT-1V',
      designation: 'W-TMM',
      position: tacticalMapMovementTargetHex,
    },
  );

export const tacticalMapJumpCombatTokens: readonly IUnitToken[] =
  tacticalMapDuelTokens(
    {
      name: 'Jumping Shadow Hawk SHD-2H',
      designation: 'JMP',
      position: tacticalMapMovementAttackerHex,
    },
    {
      unitId: tacticalMapJumpCombatTargetId,
      name: 'Jumping Locust LCT-1V',
      designation: 'J-TMM',
      position: tacticalMapMovementTargetHex,
    },
  );

export const tacticalMapMovementCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapMovementAttackerState,
    [tacticalMapMovementCombatTargetId]: tacticalMapMovementTargetState,
  },
};

export const tacticalMapWalkCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapWalkAttackerState,
    [tacticalMapWalkCombatTargetId]: tacticalMapWalkTargetState,
  },
};

export const tacticalMapJumpCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    ...tacticalMapCombatState.units,
    attacker: tacticalMapJumpAttackerState,
    [tacticalMapJumpCombatTargetId]: tacticalMapJumpTargetState,
  },
};

const tacticalMapMovementCombatGridFixture = tacticalMapMovementCombatGrid();

function tacticalMapMovementProjection({
  tokens,
  targetUnitId,
  selectedWeaponIds,
  combatState,
}: {
  readonly tokens: readonly IUnitToken[];
  readonly targetUnitId: string;
  readonly selectedWeaponIds: readonly string[];
  readonly combatState: IGameState;
}): ICombatRangeHex {
  return tacticalMapCombatProjection({
    attacker: tokens.find((token) => token.unitId === 'attacker')!,
    targetUnitId,
    targetHex: tacticalMapMovementTargetHex,
    grid: tacticalMapMovementCombatGridFixture,
    tokens,
    weapons: tacticalMapSelectedWeapons(selectedWeaponIds),
    combatState,
  });
}

export const tacticalMapMovementCombatProjection: ICombatRangeHex =
  tacticalMapMovementProjection({
    tokens: tacticalMapMovementCombatTokens,
    targetUnitId: tacticalMapMovementCombatTargetId,
    selectedWeaponIds: tacticalMapMovementCombatSelectedWeaponIds,
    combatState: tacticalMapMovementCombatState,
  });

export const tacticalMapWalkCombatProjection: ICombatRangeHex =
  tacticalMapMovementProjection({
    tokens: tacticalMapWalkCombatTokens,
    targetUnitId: tacticalMapWalkCombatTargetId,
    selectedWeaponIds: tacticalMapWalkCombatSelectedWeaponIds,
    combatState: tacticalMapWalkCombatState,
  });

export const tacticalMapJumpCombatProjection: ICombatRangeHex =
  tacticalMapMovementProjection({
    tokens: tacticalMapJumpCombatTokens,
    targetUnitId: tacticalMapJumpCombatTargetId,
    selectedWeaponIds: tacticalMapJumpCombatSelectedWeaponIds,
    combatState: tacticalMapJumpCombatState,
  });

export function tacticalMapMovementCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapMovementCombatTokens,
    combatState: tacticalMapMovementCombatState,
    targetId: tacticalMapMovementCombatTargetId,
    weaponIds: tacticalMapMovementCombatSelectedWeaponIds,
    grid: tacticalMapMovementCombatGridFixture,
  });
}

export function tacticalMapWalkCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapWalkCombatTokens,
    combatState: tacticalMapWalkCombatState,
    targetId: tacticalMapWalkCombatTargetId,
    weaponIds: tacticalMapWalkCombatSelectedWeaponIds,
    grid: tacticalMapMovementCombatGridFixture,
  });
}

export function tacticalMapJumpCombatCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapJumpCombatTokens,
    combatState: tacticalMapJumpCombatState,
    targetId: tacticalMapJumpCombatTargetId,
    weaponIds: tacticalMapJumpCombatSelectedWeaponIds,
    grid: tacticalMapMovementCombatGridFixture,
  });
}
