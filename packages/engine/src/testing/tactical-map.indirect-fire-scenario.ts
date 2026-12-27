import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type {
  ICombatRangeHex,
  IGameState,
  IHexGrid,
  IHexTerrain,
  IUnitToken,
} from '@/types/gameplay';

import {
  Facing,
  GameSide,
  MovementType,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import { tacticalMapCombatProjection } from './tactical-map.arc-scenario-helpers';
import {
  tacticalMapAttackCommitInput,
  tacticalMapSelectedWeapons,
} from './tactical-map.combat-scenarios';
import { createTacticalMapTerrainGrid } from './tactical-map.fixture-helpers';
import {
  tacticalMapCombatState,
  tacticalMapTokens,
} from './tactical-map.fixtures';

const tacticalMapIndirectFireAttackerHex = { q: 0, r: 0 } as const;
const tacticalMapIndirectFireSpotterId = 'indirect-spotter';
const tacticalMapIndirectFireSpotterHex = { q: 3, r: -1 } as const;
export const tacticalMapIndirectFireTargetId = 'indirect-target';
export const tacticalMapIndirectFireTargetHex = { q: 3, r: 0 } as const;
export const tacticalMapIndirectFireSelectedWeaponIds = ['minimum-lrm'];
export const tacticalMapSemiGuidedTagIndirectFireSelectedWeaponIds = [
  'semi-guided-lrm-15',
];

export const tacticalMapIndirectFireHexTerrain: readonly IHexTerrain[] = [
  {
    coordinate: { q: 1, r: 0 },
    elevation: 0,
    features: [{ type: TerrainType.HeavyWoods, level: 2 }],
  },
  {
    coordinate: { q: 2, r: 0 },
    elevation: 0,
    features: [{ type: TerrainType.LightWoods, level: 1 }],
  },
];

const tacticalMapIndirectFireAttackerToken: IUnitToken = {
  ...itemAt(tacticalMapTokens, 0),
  position: tacticalMapIndirectFireAttackerHex,
  facing: Facing.Southeast,
};

const tacticalMapIndirectFireSpotterToken: IUnitToken = {
  unitId: tacticalMapIndirectFireSpotterId,
  name: 'Raven RVN-3L',
  designation: 'RVN',
  position: tacticalMapIndirectFireSpotterHex,
  facing: Facing.Southwest,
  side: GameSide.Player,
  isDestroyed: false,
  isSelected: false,
  isValidTarget: false,
  unitType: TokenUnitType.Mech,
};

const tacticalMapIndirectFireTargetToken: IUnitToken = {
  unitId: tacticalMapIndirectFireTargetId,
  name: 'Locust LCT-1V',
  designation: 'LCT',
  position: tacticalMapIndirectFireTargetHex,
  facing: Facing.North,
  side: GameSide.Opponent,
  isDestroyed: false,
  isSelected: false,
  isValidTarget: true,
  isActiveTarget: true,
  unitType: TokenUnitType.Mech,
};

export const tacticalMapIndirectFireTokens: readonly IUnitToken[] = [
  tacticalMapIndirectFireAttackerToken,
  tacticalMapIndirectFireSpotterToken,
  tacticalMapIndirectFireTargetToken,
];

export const tacticalMapNarcBeaconIndirectFireTokens: readonly IUnitToken[] = [
  tacticalMapIndirectFireAttackerToken,
  tacticalMapIndirectFireTargetToken,
];

export const tacticalMapIndirectFireCombatState: IGameState = {
  ...tacticalMapCombatState,
  units: {
    attacker: {
      ...entryAt(tacticalMapCombatState.units, 'attacker'),
      position: tacticalMapIndirectFireAttackerHex,
      facing: Facing.Southeast,
      movementThisTurn: MovementType.Stationary,
    },
    [tacticalMapIndirectFireSpotterId]: {
      ...entryAt(tacticalMapCombatState.units, 'attacker'),
      id: tacticalMapIndirectFireSpotterId,
      side: GameSide.Player,
      position: tacticalMapIndirectFireSpotterHex,
      facing: Facing.Southwest,
      movementThisTurn: MovementType.Stationary,
    },
    [tacticalMapIndirectFireTargetId]: {
      ...entryAt(tacticalMapCombatState.units, 'blocked-target'),
      id: tacticalMapIndirectFireTargetId,
      side: GameSide.Opponent,
      position: tacticalMapIndirectFireTargetHex,
      facing: Facing.North,
      movementThisTurn: MovementType.Stationary,
    },
  },
};

export const tacticalMapForwardObserverIndirectFireCombatState: IGameState = {
  ...tacticalMapIndirectFireCombatState,
  units: {
    ...tacticalMapIndirectFireCombatState.units,
    [tacticalMapIndirectFireSpotterId]: {
      ...entryAt(
        tacticalMapIndirectFireCombatState.units,
        tacticalMapIndirectFireSpotterId,
      ),
      movementThisTurn: MovementType.Walk,
      pilotSpas: ['forward_observer'],
    },
  },
};

export const tacticalMapNarcBeaconIndirectFireCombatState: IGameState = {
  ...tacticalMapIndirectFireCombatState,
  units: {
    attacker: entryAt(tacticalMapIndirectFireCombatState.units, 'attacker'),
    [tacticalMapIndirectFireTargetId]: {
      ...entryAt(
        tacticalMapIndirectFireCombatState.units,
        tacticalMapIndirectFireTargetId,
      ),
      narcMarkedByTeams: [GameSide.Player],
    } as IGameState['units'][string] & {
      readonly narcMarkedByTeams: readonly string[];
    },
  },
};
export const tacticalMapINarcBeaconIndirectFireCombatState: IGameState = {
  ...tacticalMapIndirectFireCombatState,
  units: {
    attacker: entryAt(tacticalMapIndirectFireCombatState.units, 'attacker'),
    [tacticalMapIndirectFireTargetId]: {
      ...entryAt(
        tacticalMapIndirectFireCombatState.units,
        tacticalMapIndirectFireTargetId,
      ),
      iNarcMarkedByTeams: [GameSide.Player],
    } as IGameState['units'][string] & {
      readonly iNarcMarkedByTeams: readonly string[];
    },
  },
};
export const tacticalMapSemiGuidedTagIndirectFireCombatState: IGameState = {
  ...tacticalMapIndirectFireCombatState,
  units: {
    attacker: entryAt(tacticalMapIndirectFireCombatState.units, 'attacker'),
    [tacticalMapIndirectFireTargetId]: {
      ...entryAt(
        tacticalMapIndirectFireCombatState.units,
        tacticalMapIndirectFireTargetId,
      ),
      tagDesignated: true,
    },
  },
};

function tacticalMapIndirectFireGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapIndirectFireHexTerrain, {
    missingHexLabel: 'tactical-map indirect',
  });
}

export const tacticalMapIndirectFireCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapIndirectFireAttackerToken,
    targetUnitId: tacticalMapIndirectFireTargetId,
    targetHex: tacticalMapIndirectFireTargetHex,
    grid: tacticalMapIndirectFireGrid(),
    tokens: tacticalMapIndirectFireTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapIndirectFireSelectedWeaponIds,
    ),
    combatState: tacticalMapIndirectFireCombatState,
  });

export const tacticalMapForwardObserverIndirectFireCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapIndirectFireAttackerToken,
    targetUnitId: tacticalMapIndirectFireTargetId,
    targetHex: tacticalMapIndirectFireTargetHex,
    grid: tacticalMapIndirectFireGrid(),
    tokens: tacticalMapIndirectFireTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapIndirectFireSelectedWeaponIds,
    ),
    combatState: tacticalMapForwardObserverIndirectFireCombatState,
  });

export const tacticalMapNarcBeaconIndirectFireCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapIndirectFireAttackerToken,
    targetUnitId: tacticalMapIndirectFireTargetId,
    targetHex: tacticalMapIndirectFireTargetHex,
    grid: tacticalMapIndirectFireGrid(),
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapIndirectFireSelectedWeaponIds,
    ),
    combatState: tacticalMapNarcBeaconIndirectFireCombatState,
  });

export const tacticalMapINarcBeaconIndirectFireCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapIndirectFireAttackerToken,
    targetUnitId: tacticalMapIndirectFireTargetId,
    targetHex: tacticalMapIndirectFireTargetHex,
    grid: tacticalMapIndirectFireGrid(),
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapIndirectFireSelectedWeaponIds,
    ),
    combatState: tacticalMapINarcBeaconIndirectFireCombatState,
  });

export const tacticalMapSemiGuidedTagIndirectFireCombatProjection: ICombatRangeHex =
  tacticalMapCombatProjection({
    attacker: tacticalMapIndirectFireAttackerToken,
    targetUnitId: tacticalMapIndirectFireTargetId,
    targetHex: tacticalMapIndirectFireTargetHex,
    grid: tacticalMapIndirectFireGrid(),
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    weapons: tacticalMapSelectedWeapons(
      tacticalMapSemiGuidedTagIndirectFireSelectedWeaponIds,
    ),
    combatState: tacticalMapSemiGuidedTagIndirectFireCombatState,
  });

export function tacticalMapIndirectFireCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapIndirectFireTokens,
    combatState: tacticalMapIndirectFireCombatState,
    targetId: tacticalMapIndirectFireTargetId,
    weaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    grid: tacticalMapIndirectFireGrid(),
  });
}

export function tacticalMapForwardObserverIndirectFireCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapIndirectFireTokens,
    combatState: tacticalMapForwardObserverIndirectFireCombatState,
    targetId: tacticalMapIndirectFireTargetId,
    weaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    grid: tacticalMapIndirectFireGrid(),
  });
}

export function tacticalMapNarcBeaconIndirectFireCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapNarcBeaconIndirectFireCombatState,
    targetId: tacticalMapIndirectFireTargetId,
    weaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    grid: tacticalMapIndirectFireGrid(),
  });
}

export function tacticalMapINarcBeaconIndirectFireCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapINarcBeaconIndirectFireCombatState,
    targetId: tacticalMapIndirectFireTargetId,
    weaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    grid: tacticalMapIndirectFireGrid(),
  });
}

export function tacticalMapSemiGuidedTagIndirectFireCommitInput(): IApplyAttackInput {
  return tacticalMapAttackCommitInput({
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapSemiGuidedTagIndirectFireCombatState,
    targetId: tacticalMapIndirectFireTargetId,
    weaponIds: tacticalMapSemiGuidedTagIndirectFireSelectedWeaponIds,
    grid: tacticalMapIndirectFireGrid(),
  });
}
