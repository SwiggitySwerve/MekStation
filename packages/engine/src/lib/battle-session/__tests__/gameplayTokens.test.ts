import type { IFogContact } from '@/types/gameplay/FogView';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { fogViewOf } from '@/testing/fogViewOf';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IHexCoordinate,
  LockState,
  MovementType,
  TerrainType,
  type IGameSession,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { buildGameplayTokens } from '../gameplayTokens';

const SIDE_OWNERS = {
  [GameSide.Player]: 'player-1',
  [GameSide.Opponent]: 'opponent-1',
} as const;

function setHexTerrain(
  grid: IHexGrid,
  coord: IHexCoordinate,
  terrain: TerrainType,
  elevation = 0,
): IHexGrid {
  const key = coordToKey(coord);
  const hex = grid.hexes.get(key);
  if (!hex) {
    throw new Error(`Missing test hex ${key}`);
  }

  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...hex, terrain, elevation });
  return { ...grid, hexes };
}

function makeUnitState({
  id,
  side,
  position,
  facing = Facing.Southeast,
}: {
  readonly id: string;
  readonly side: GameSide;
  readonly position: { readonly q: number; readonly r: number };
  readonly facing?: Facing;
}): IUnitGameState {
  return {
    id,
    side,
    position,
    facing,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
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

function makeState(): IGameState {
  return {
    gameId: 'visibility-map',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      attacker: makeUnitState({
        id: 'attacker',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
      }),
      target: makeUnitState({
        id: 'target',
        side: GameSide.Opponent,
        position: { q: 3, r: 0 },
      }),
    },
    turnEvents: [],
  };
}

/**
 * The public GameCreated seed: the attacker deploys first on the player
 * side and the target first on the opponent side, so deployPlacementsFor
 * puts the target at (-2,-5) facing South.
 */
const GAME_CREATED_EVENT = {
  type: GameEventType.GameCreated,
  payload: {
    units: [
      { id: 'attacker', side: GameSide.Player },
      { id: 'target', side: GameSide.Opponent },
    ],
  },
};

function makeSession(
  currentState: IGameState,
  grid: IHexGrid,
  events: readonly unknown[] = [GAME_CREATED_EVENT],
): {
  readonly session: IGameSession;
  readonly visibilityState: IGameState & {
    readonly sideOwners: IGameSession['sideOwners'];
    readonly grid: IHexGrid;
  };
} {
  const config = {
    mapRadius: 4,
    fogOfWar: true,
    turnLimit: 0,
    victoryConditions: [],
    optionalRules: [],
  } as unknown as IGameSession['config'];
  const sideOwners = SIDE_OWNERS as unknown as IGameSession['sideOwners'];
  const session = {
    id: 'session-visibility',
    config,
    currentState,
    units: [],
    events,
    sideOwners,
  } as unknown as IGameSession;

  return {
    session,
    visibilityState: {
      ...currentState,
      sideOwners,
      grid,
    },
  };
}

describe('buildGameplayTokens under fog', () => {
  /** Woods hide the target, three hexes away, from the attacker. */
  function hiddenTarget(fogView?: IGameState['fogView']) {
    const currentState = { ...makeState(), ...(fogView && { fogView }) };
    let grid = createMinimalGrid(4);
    grid = setHexTerrain(grid, { q: 1, r: 0 }, TerrainType.HeavyWoods);
    grid = setHexTerrain(grid, { q: 2, r: 0 }, TerrainType.LightWoods);
    const { session, visibilityState } = makeSession(currentState, grid);
    return buildGameplayTokens({
      currentState,
      config: session.config,
      session,
      unitInfoLookup: {
        attacker: { name: 'Attacker', side: GameSide.Player },
        target: { name: 'Target', side: GameSide.Opponent },
      },
      selectedUnitId: 'attacker',
      validTargetIds: ['target'],
      activeTargetId: 'target',
      playerSide: GameSide.Player,
      localFogPlayerId: 'player-1',
      visibilityState,
    });
  }
  const contact = (lastKnown?: IFogContact['lastKnown']) =>
    fogViewOf({ target: { seen: false, lastKnown } });

  it('marks an unseen contact where and how the view last saw it', () => {
    const position = { q: 0, r: 1 };
    const tokens = hiddenTarget(
      contact({ position, facing: Facing.Northeast }),
    );
    expect(tokens.find(({ unitId }) => unitId === 'target')).toMatchObject({
      fogStatus: 'lastKnown',
      lastKnownPosition: position,
      facing: Facing.Northeast,
      isValidTarget: false,
      isActiveTarget: false,
    });
  });

  it('leaves out a contact whose last hex was seen to be empty', () => {
    const tokens = hiddenTarget(contact());
    expect(tokens.map(({ unitId }) => unitId)).toEqual(['attacker']);
  });

  it('leaves out an unseen enemy nothing is known of, not even its start', () => {
    const tokens = hiddenTarget();
    expect(tokens.map(({ unitId }) => unitId)).toEqual(['attacker']);
  });
});

describe('buildGameplayTokens', () => {
  it('keeps clear-LOS fog targets visible and targetable', () => {
    const currentState = makeState();
    const grid = createMinimalGrid(4);
    const { session, visibilityState } = makeSession(currentState, grid);

    const tokens = buildGameplayTokens({
      currentState,
      config: session.config,
      session,
      unitInfoLookup: {
        attacker: { name: 'Attacker', side: GameSide.Player },
        target: { name: 'Target', side: GameSide.Opponent },
      },
      selectedUnitId: 'attacker',
      validTargetIds: ['target'],
      activeTargetId: 'target',
      playerSide: GameSide.Player,
      localFogPlayerId: 'player-1',
      visibilityState,
    });

    const target = tokens.find((token) => token.unitId === 'target');
    expect(target).toMatchObject({
      isValidTarget: true,
      isActiveTarget: true,
    });
    // Under fog every token is marked, so the map can withhold an unmarked one.
    expect(target?.fogStatus).toBe('visible');
    expect(tokens.find((token) => token.unitId === 'attacker')?.fogStatus).toBe(
      'visible',
    );
  });

  it('marks the active unit, but never a fog-hidden one', () => {
    const build = (grid: IHexGrid, activeUnitId: string) => {
      const currentState = makeState();
      const { session, visibilityState } = makeSession(currentState, grid);
      return buildGameplayTokens({
        currentState,
        config: session.config,
        session,
        unitInfoLookup: {
          attacker: { name: 'Attacker', side: GameSide.Player },
          target: { name: 'Target', side: GameSide.Opponent },
        },
        selectedUnitId: null,
        validTargetIds: [],
        activeTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: 'player-1',
        visibilityState,
        activeUnitId,
      });
    };
    const flag = (tokens: ReturnType<typeof build>, unitId: string) =>
      tokens.find((token) => token.unitId === unitId)?.isActiveUnit;

    // Clear LOS: the active enemy is visible and marked.
    expect(flag(build(createMinimalGrid(4), 'target'), 'target')).toBe(true);
    expect(flag(build(createMinimalGrid(4), 'attacker'), 'target')).toBe(
      undefined,
    );

    // Woods block LOS: the active enemy is hidden, so the marker must not
    // point the viewer at it.
    let woods = createMinimalGrid(4);
    woods = setHexTerrain(woods, { q: 1, r: 0 }, TerrainType.HeavyWoods);
    woods = setHexTerrain(woods, { q: 2, r: 0 }, TerrainType.LightWoods);
    const hidden = build(woods, 'target');
    expect(flag(hidden, 'target')).toBe(undefined);
  });
});
