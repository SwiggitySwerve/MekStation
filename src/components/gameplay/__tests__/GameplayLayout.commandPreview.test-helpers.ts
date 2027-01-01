import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  RangeBracket,
  TerrainType,
  TokenUnitType,
  type IGameState,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementRangeHex,
  type IUnitGameState,
  type IUnitToken,
  type IWeaponStatus,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { visibleUnitIds } from '../fogVisibility';
import {
  buildCommandPreviewInputs,
  type IBuildCommandPreviewInputsParams,
} from '../GameplayLayout.commandPreview';
import { buildGameplayTacticalProjectionFrame } from '../GameplayLayout.tacticalProjection';

/**
 * The preview inputs for a battle, with the projection frame and the physical
 * option map built from it as the layout builds them, for the player's side.
 */
function buildLayoutPreviewInputs(
  params: Omit<
    IBuildCommandPreviewInputsParams,
    'tacticalProjectionFrame' | 'physicalAttackOptionsByTargetId'
  > &
    Pick<
      Parameters<typeof buildGameplayTacticalProjectionFrame>[0] &
        Parameters<typeof buildPhysicalAttackOptionsByTargetId>[0],
      | 'events'
      | 'unitBindings'
      | 'boardSize'
      | 'unitWeapons'
      | 'selectedWeaponIds'
      | 'optionalRules'
      | 'environmentalConditions'
    > & { readonly grid: IHexGrid | null },
) {
  const visible = visibleUnitIds(params.tokens);
  return buildCommandPreviewInputs({
    ...params,
    tacticalProjectionFrame: buildGameplayTacticalProjectionFrame({
      ...params,
      sessionId: params.currentState.gameId,
      playerSide: GameSide.Player,
      hexTerrain: [],
      movementRange: [],
    }),
    physicalAttackOptionsByTargetId: buildPhysicalAttackOptionsByTargetId({
      ...params,
      combatGrid: params.grid,
      isTargetHidden: (id) => !visible.has(id),
    }),
  });
}

function makeUnitState({
  id,
  side,
  position,
}: {
  readonly id: string;
  readonly side: GameSide;
  readonly position: IHexCoordinate;
}): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    gunnery: 4,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

function makeState(overrides: Partial<IGameState> = {}): IGameState {
  return {
    gameId: 'game-1',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      a1: makeUnitState({
        id: 'a1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
      }),
      t1: makeUnitState({
        id: 't1',
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
      }),
    },
    turnEvents: [],
    ...overrides,
  };
}

function makeToken(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

function makeUnitBinding(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: 'a1',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'attacker-ref',
    pilotRef: 'pilot-a',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  } as IGameUnit;
}

function makeWeapon(overrides: Partial<IWeaponStatus> = {}): IWeaponStatus {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    location: 'right_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 2, medium: 4, long: 6 },
    ...overrides,
  };
}

function gridWithTerrain(
  coord: IHexCoordinate,
  terrain: string,
  radius = 3,
): IHexGrid {
  const grid = createMinimalGrid(radius);
  const key = coordToKey(coord);
  const hex = grid.hexes.get(key);
  if (!hex) {
    throw new Error(`test grid missing hex ${key}`);
  }
  return {
    ...grid,
    hexes: new Map(grid.hexes).set(key, { ...hex, terrain }),
  };
}

/** A fresh shooter and, two hexes east, the valid target it has not fired on. */
function makeShotScene() {
  return {
    grid: createMinimalGrid(3),
    attacker: makeToken({
      unitId: 'a1',
      isSelected: true,
      position: { q: 0, r: 0 },
      facing: Facing.Southeast,
    }),
    target: makeToken({
      unitId: 't1',
      side: GameSide.Opponent,
      isValidTarget: true,
      position: { q: 2, r: 0 },
      facing: Facing.North,
    }),
  };
}

/** The preview of a physical attack by `a1` on `t1` in the next hex. */
function buildAdjacentAttackPreview({
  attacker,
  unitBindings = [makeUnitBinding()],
  grid = createMinimalGrid(3),
  ...attack
}: Pick<
  IBuildCommandPreviewInputsParams,
  'physicalAttackType' | 'physicalAttackLimb'
> & {
  readonly attacker?: Partial<IUnitGameState>;
  readonly unitBindings?: IGameUnit[];
  readonly grid?: IHexGrid;
}) {
  const currentState = makeState({
    phase: GamePhase.PhysicalAttack,
    units: {
      a1: {
        ...makeUnitState({
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
        }),
        ...attacker,
      },
      t1: makeUnitState({
        id: 't1',
        side: GameSide.Opponent,
        position: { q: 1, r: 0 },
      }),
    },
  });
  return buildLayoutPreviewInputs({
    currentState,
    selectedUnitId: 'a1',
    activeTargetId: null,
    tokens: [
      makeToken({
        unitId: 't1',
        side: GameSide.Opponent,
        position: currentState.units.t1.position,
      }),
    ],
    unitBindings,
    boardSize: hexagonOf(3),
    grid,
    unitWeapons: {},
    hitChance: null,
    physicalAttackTargetId: 't1',
    ...attack,
  });
}

export {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  RangeBracket,
  TerrainType,
  TokenUnitType,
  UnitType,
  buildAdjacentAttackPreview,
  buildLayoutPreviewInputs,
  createMinimalGrid,
  gridWithTerrain,
  makeShotScene,
  makeState,
  makeToken,
  makeUnitBinding,
  makeUnitState,
  makeWeapon,
  terrainStringFromFeatures,
};

export type { IMovementRangeHex };
