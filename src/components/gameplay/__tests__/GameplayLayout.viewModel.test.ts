import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  Facing,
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

import {
  buildGameplayTokens,
  NEVER_OBSERVED_CONTACT_FACING,
  type IFogContactObservation,
} from '../GameplayLayout.viewModel';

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

function makeSession(
  currentState: IGameState,
  grid: IHexGrid,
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
    events: [],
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

describe('buildGameplayTokens fog contact memory (audit 2026-06-09 W5.1a)', () => {
  /**
   * Build a grid whose woods corridor blocks LOS along the +q axis:
   * heavy woods at (1,0) + light woods at (2,0) push the cumulative
   * intervening cover past the LOS threshold, so anything at (3..4, 0)
   * is hidden from an observer at (0,0) while hexes on clear lines
   * (e.g. (0,1), (0,2)) stay visible.
   */
  function makeWoodsGrid(): IHexGrid {
    let grid = createMinimalGrid(4);
    grid = setHexTerrain(grid, { q: 1, r: 0 }, TerrainType.HeavyWoods);
    grid = setHexTerrain(grid, { q: 2, r: 0 }, TerrainType.LightWoods);
    return grid;
  }

  /**
   * Run one buildGameplayTokens pass with the target at `targetPos`,
   * threading the SAME `fogContactMemory` map between calls — the
   * way GameplayLayout threads its per-session memory ref.
   */
  function buildTargetToken(
    targetPos: IHexCoordinate,
    fogContactMemory: Map<string, IFogContactObservation>,
    grid: IHexGrid,
    targetFacing: Facing = Facing.Southeast,
  ) {
    const currentState = makeState();
    currentState.units.target = makeUnitState({
      id: 'target',
      side: GameSide.Opponent,
      position: targetPos,
      facing: targetFacing,
    });
    const { session, visibilityState } = makeSession(currentState, grid);
    const tokens = buildGameplayTokens({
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
      fogContactMemory,
    });
    return tokens.find((token) => token.unitId === 'target');
  }

  it('freezes the ghost at the last observed hex while the contact moves unseen', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    // 1) Contact observed in the open at (0,1).
    const seen = buildTargetToken({ q: 0, r: 1 }, fogContactMemory, grid);
    expect(seen?.fogStatus).toBe('visible');

    // 2) Contact slips behind the woods to (3,0) — ghost must freeze
    //    at the last OBSERVED hex (0,1), not the live position.
    const hidden = buildTargetToken({ q: 3, r: 0 }, fogContactMemory, grid);
    expect(hidden).toMatchObject({
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 0, r: 1 },
    });

    // 3) Contact keeps moving while hidden — the ghost must NOT follow.
    const stillHidden = buildTargetToken(
      { q: 4, r: 0 },
      fogContactMemory,
      grid,
    );
    expect(stillHidden).toMatchObject({
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 0, r: 1 },
    });
  });

  it('re-arms the ghost position after the contact is re-acquired', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    buildTargetToken({ q: 0, r: 1 }, fogContactMemory, grid); // observed
    buildTargetToken({ q: 3, r: 0 }, fogContactMemory, grid); // lost

    // Re-acquired on a clear line at (0,2)…
    const reacquired = buildTargetToken({ q: 0, r: 2 }, fogContactMemory, grid);
    expect(reacquired?.fogStatus).toBe('visible');

    // …then lost again: the ghost now freezes at the NEW last-seen hex.
    const lostAgain = buildTargetToken({ q: 4, r: 0 }, fogContactMemory, grid);
    expect(lostAgain).toMatchObject({
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 0, r: 2 },
    });
  });

  it('falls back to the live position for a never-observed contact', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    // Contact starts hidden and was never observed — the only known
    // intel is the deployment-time position, which is what legacy
    // callers (no memory map) also surface.
    const neverSeen = buildTargetToken({ q: 3, r: 0 }, fogContactMemory, grid);
    expect(neverSeen).toMatchObject({
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 3, r: 0 },
    });
  });

  it('keeps the last observed facing while the contact turns unseen', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    const seen = buildTargetToken(
      { q: 0, r: 1 },
      fogContactMemory,
      grid,
      Facing.Northeast,
    );
    expect(seen?.facing).toBe(Facing.Northeast);

    // Hidden behind the woods, it turns twice: the ghost keeps Northeast.
    const hidden = buildTargetToken(
      { q: 3, r: 0 },
      fogContactMemory,
      grid,
      Facing.South,
    );
    expect(hidden).toMatchObject({
      fogStatus: 'lastKnown',
      facing: Facing.Northeast,
    });
    const turnedAgain = buildTargetToken(
      { q: 4, r: 0 },
      fogContactMemory,
      grid,
      Facing.Northwest,
    );
    expect(turnedAgain?.facing).toBe(Facing.Northeast);
  });

  it('shows the live facing again once the contact is back in view', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    buildTargetToken({ q: 0, r: 1 }, fogContactMemory, grid, Facing.Northeast);
    buildTargetToken({ q: 3, r: 0 }, fogContactMemory, grid, Facing.South);
    const reacquired = buildTargetToken(
      { q: 0, r: 2 },
      fogContactMemory,
      grid,
      Facing.Southwest,
    );
    expect(reacquired?.fogStatus).toBe('visible');
    expect(reacquired?.facing).toBe(Facing.Southwest);
  });

  it('keeps the facing seen in view when a never-observed contact turns after dropping back into fog', () => {
    const grid = makeWoodsGrid();
    const fogContactMemory = new Map<string, IFogContactObservation>();

    // Never observed: neutral facing.
    const unseen = buildTargetToken(
      { q: 3, r: 0 },
      fogContactMemory,
      grid,
      Facing.South,
    );
    expect(unseen?.facing).toBe(NEVER_OBSERVED_CONTACT_FACING);
    // In view facing Northeast.
    const seen = buildTargetToken(
      { q: 0, r: 1 },
      fogContactMemory,
      grid,
      Facing.Northeast,
    );
    expect(seen).toMatchObject({
      fogStatus: 'visible',
      facing: Facing.Northeast,
    });
    // Back in fog, it turns: the ghost keeps the facing seen in view.
    const hiddenAgain = buildTargetToken(
      { q: 3, r: 0 },
      fogContactMemory,
      grid,
      Facing.Northwest,
    );
    expect(hiddenAgain).toMatchObject({
      fogStatus: 'lastKnown',
      facing: Facing.Northeast,
    });
  });

  it('shows a never-observed contact at the neutral facing, not its live one', () => {
    const grid = makeWoodsGrid();
    const neverSeen = buildTargetToken(
      { q: 3, r: 0 },
      new Map<string, IFogContactObservation>(),
      grid,
      Facing.South,
    );
    expect(neverSeen).toMatchObject({
      fogStatus: 'lastKnown',
      facing: NEVER_OBSERVED_CONTACT_FACING,
    });
    expect(NEVER_OBSERVED_CONTACT_FACING).not.toBe(Facing.South);
  });
});

describe('buildGameplayTokens', () => {
  it('uses the battle grid for fog visibility so LOS blockers hide target tokens', () => {
    const currentState = makeState();
    let grid = createMinimalGrid(4);
    grid = setHexTerrain(grid, { q: 1, r: 0 }, TerrainType.HeavyWoods);
    grid = setHexTerrain(grid, { q: 2, r: 0 }, TerrainType.LightWoods);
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
      fogStatus: 'lastKnown',
      isValidTarget: false,
      isActiveTarget: false,
      lastKnownPosition: { q: 3, r: 0 },
    });
  });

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
    expect(hidden.find((token) => token.unitId === 'target')?.fogStatus).toBe(
      'lastKnown',
    );
    expect(flag(hidden, 'target')).toBe(undefined);
  });
});
