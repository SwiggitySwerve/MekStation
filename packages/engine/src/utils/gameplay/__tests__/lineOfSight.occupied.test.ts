/**
 * Focused regression suite for the consolidated low-level occupied LOS owner
 * (`lineOfSight.occupied.ts`) shared across authoritative visibility
 * (`visibility.ts`) and direct/spotter combat projection
 * (`combatProjection.los.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/LosEffects.java:1490,1536-1548,1578-1587,2050-2060`
 *   (grounded DropShips block intervening LOS as 10-level tall buildings;
 *   endpoint hexes ignored; airborne/spaceborne/destroyed excluded)
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1975`
 *   (`ADVANCED_COMBAT_TAC_OPS_LOS1` vs standard TW non-diagram LOS)
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:25882-25885`,
 *   `megamek/src/megamek/server/ServerHelper.java:401-407`
 *   (authoritative double-blind visibility delegates to `LosEffects.calculateLOS`)
 */

import type {
  IGameEvent,
  IGameSession,
  IGameState,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  filterEventForPlayer,
  filterEventForSpectator,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  resolveCombatLineOfSightContext,
  resolveSessionCombatLineOfSightContext,
} from '@/utils/gameplay/combatProjection.los';
import { createHeatGeneratedEvent } from '@/utils/gameplay/gameEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { resolveOccupiedLineOfSightContext } from '@/utils/gameplay/lineOfSight.occupied';
import { unitToLosOccupantState } from '@/utils/gameplay/unitFootprint';
import {
  buildSessionVisibilityState,
  buildVisibilityState,
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
} from '@/utils/gameplay/visibility';

const PLAYER_ID = 'pid_player';
const OPPONENT_ID = 'pid_opponent';

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

function makeRadiusGrid(
  radius: number,
  overrides: readonly IHex[] = [],
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      if (Math.abs(q + r) <= radius) {
        hexes.set(`${q},${r}`, makeHex(q, r));
      }
    }
  }
  for (const hex of overrides) {
    hexes.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius }, hexes };
}

function makeElevatedMidPathWoodsGrid(): IHexGrid {
  return makeRadiusGrid(5, [
    makeHex(0, 0, TerrainType.Clear, 2),
    makeHex(1, 0, TerrainType.Clear, 0),
    makeHex(2, 0, TerrainType.HeavyWoods, 0),
    makeHex(3, 0, TerrainType.LightWoods, 0),
    makeHex(4, 0, TerrainType.Clear, 0),
  ]);
}

function makeAeroState(overrides: {
  readonly altitude: number;
  readonly airborneState: 'grounded' | 'airborne' | 'taking-off' | 'landing';
  readonly offMap?: boolean;
  readonly destroyed?: boolean;
}) {
  const state = createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
  });
  state.altitude = overrides.altitude;
  state.airborneState = overrides.airborneState;
  state.offMap = overrides.offMap ?? false;
  state.destroyed = overrides.destroyed ?? false;
  return { kind: 'aero' as const, state };
}

function makeUnit(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.Southeast,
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
    ...overrides,
  };
}

function makeGameState(units: readonly IUnitGameState[]): IGameState {
  const unitMap: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    unitMap[unit.id] = unit;
  }
  return {
    gameId: 'game-shared-occupied-los',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: unitMap,
    turnEvents: [],
  };
}

describe('shared occupied LOS owner (visibility + combatProjection.los parity)', () => {
  // MegaMek 48fcb2f64, LosEffects.java:1536-1548, Entity.java:15944-15948.
  it.each(['grounded', 'airborne', 'taking-off', 'landing'] as const)(
    'uses represented %s DropShip state despite a stale airborne flag at altitude zero',
    (airborneState) => {
      const grid = makeRadiusGrid(3);
      const ds = makeUnit(
        'ds',
        GameSide.Player,
        { q: 1, r: 0 },
        {
          unitType: UnitType.DROPSHIP,
          isAirborne: airborneState === 'grounded',
          combatState: makeAeroState({ altitude: 0, airborneState }),
        },
      );
      const context = resolveOccupiedLineOfSightContext({
        grid,
        units: { ds },
      });
      const los = calculateLOS(
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        context.grid,
        undefined,
        undefined,
        context.losOptions,
      );
      expect(los.hasLOS).toBe(airborneState !== 'grounded');
      expect(unitToLosOccupantState(ds).airborne).toBe(
        airborneState !== 'grounded',
      );
    },
  );
  it('avoids cloning or iterating the full hex map during fog visibility checks with grounded DropShips', () => {
    const grid = makeRadiusGrid(12, [
      makeHex(-4, 0, TerrainType.Clear, 0, 'stale-marker'),
    ]);
    expect(grid.hexes.size).toBe(469);

    const state = buildVisibilityState(
      makeGameState([
        makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'ds-1',
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            unitType: UnitType.DROPSHIP,
          },
        ),
        makeUnit('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
        makeUnit('e-flank', GameSide.Opponent, { q: 0, r: 2 }),
      ]),
      {
        grid,
        sideOwners: {
          [GameSide.Player]: PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_ID,
        },
        optionalRules: [],
      },
    );

    const entriesSpy = jest.spyOn(grid.hexes, 'entries');
    const keysSpy = jest.spyOn(grid.hexes, 'keys');
    const valuesSpy = jest.spyOn(grid.hexes, 'values');
    const forEachSpy = jest.spyOn(grid.hexes, 'forEach');
    const iteratorSpy = jest.spyOn(grid.hexes, Symbol.iterator);
    const getSpy = jest.spyOn(grid.hexes, 'get');

    expect(canPlayerSeeUnit(PLAYER_ID, 'ds-1', state)).toBe(true);
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(false);
    // (0,1) is a footprint hex of ds-1 at (1,0) (Dropship.java:581-589).
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-flank', state)).toBe(false);
    expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['ds-1', 'p1']);

    expect(entriesSpy).not.toHaveBeenCalled();
    expect(keysSpy).not.toHaveBeenCalled();
    expect(valuesSpy).not.toHaveBeenCalled();
    expect(forEachSpy).not.toHaveBeenCalled();
    expect(iteratorSpy).not.toHaveBeenCalled();
    // Only hexes on the actual LOS traces are queried via O(1) get().
    expect(getSpy.mock.calls.length).toBeGreaterThan(0);
    expect(getSpy.mock.calls.length).toBeLessThan(30);
  });

  it('avoids O(E*U) repeated viewer sweeps in visibleUnitsForPlayer and skips LOS context when no observer is in sensor range', () => {
    const grid = makeRadiusGrid(15);
    const units: IUnitGameState[] = [];
    let sideReads = 0;
    let sensorRangeReads = 0;
    let dropShipUnitTypeReads = 0;

    const instrumentUnit = (unit: IUnitGameState): IUnitGameState => {
      const actualSide = unit.side;
      const actualUnitType = unit.unitType;
      const wrapped: IUnitGameState & { sensorRange?: number } = { ...unit };
      Object.defineProperty(wrapped, 'side', {
        enumerable: true,
        get() {
          sideReads += 1;
          return actualSide;
        },
      });
      Object.defineProperty(wrapped, 'sensorRange', {
        enumerable: true,
        get() {
          sensorRangeReads += 1;
          return 10;
        },
      });
      if (actualUnitType === UnitType.DROPSHIP) {
        Object.defineProperty(wrapped, 'unitType', {
          enumerable: true,
          get() {
            dropShipUnitTypeReads += 1;
            return actualUnitType;
          },
        });
      }
      return wrapped;
    };

    for (let i = 0; i < 6; i += 1) {
      units.push(
        instrumentUnit(makeUnit(`p-${i}`, GameSide.Player, { q: 0, r: i })),
      );
    }
    units.push(
      instrumentUnit(
        makeUnit(
          'ds-1',
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            unitType: UnitType.DROPSHIP,
          },
        ),
      ),
    );
    for (let i = 0; i < 10; i += 1) {
      units.push(
        instrumentUnit(
          makeUnit(`e-${i}`, GameSide.Opponent, { q: 2, r: i % 5 }),
        ),
      );
    }

    const state = buildVisibilityState(makeGameState(units), {
      grid,
      sideOwners: {
        [GameSide.Player]: PLAYER_ID,
        [GameSide.Opponent]: OPPONENT_ID,
      },
      optionalRules: [],
    });

    const visible = visibleUnitsForPlayer(PLAYER_ID, state);
    expect(visible).toContain('ds-1');
    expect(visible).toContain('p-0');
    // Single partition pass over 17 units (not 17 * 12 = 204 side reads).
    expect(sideReads).toBe(units.length);
    // Sensor range computed once per owned observer (6, not 6 * 11 = 66).
    expect(sensorRangeReads).toBe(6);
    // The DropShip is resolved once for all six observers: one read for its
    // hexes and a handful for its height, not that for each of them.
    expect(dropShipUnitTypeReads).toBeLessThan(10);

    // Out-of-range enemies & spectator (0 owned observers) skip LOS context completely.
    dropShipUnitTypeReads = 0;
    const getSpy = jest.spyOn(grid.hexes, 'get');
    const farState = buildVisibilityState(
      makeGameState([
        instrumentUnit(makeUnit('p-0', GameSide.Player, { q: -12, r: 0 })),
        instrumentUnit(
          makeUnit(
            'ds-1',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
        ),
        instrumentUnit(makeUnit('e-far', GameSide.Opponent, { q: 12, r: 0 })),
      ]),
      {
        grid,
        sideOwners: {
          [GameSide.Player]: PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_ID,
        },
        optionalRules: [],
      },
    );

    expect(canPlayerSeeUnit(PLAYER_ID, 'e-far', farState)).toBe(false);
    expect(visibleUnitsForPlayer(PLAYER_ID, farState)).toEqual(['p-0']);
    expect(canPlayerSeeUnit('pid_spectator', 'e-far', farState)).toBe(false);
    expect(visibleUnitsForPlayer('pid_spectator', farState)).toEqual([]);
    expect(dropShipUnitTypeReads).toBe(0);
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('excludes off-map aerospace DropShips even when isAirborne is explicitly false across both visibility and combat projection', () => {
    const grid = makeRadiusGrid(4);
    const offMapDropShip = makeUnit(
      'ds-offmap',
      GameSide.Opponent,
      { q: 1, r: 0 },
      {
        unitType: UnitType.DROPSHIP,
        isAirborne: false,
        combatState: makeAeroState({
          altitude: 0,
          airborneState: 'grounded',
          offMap: true,
        }),
      },
    );
    const baseState = makeGameState([
      makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
      offMapDropShip,
      makeUnit('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
    ]);

    const combatLos = resolveCombatLineOfSightContext({
      grid,
      combatState: baseState,
      optionalRules: [],
    });
    expect(
      calculateLOS(
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        combatLos.grid,
        undefined,
        undefined,
        combatLos.losOptions,
      ).hasLOS,
    ).toBe(true);

    const visibilityState = buildVisibilityState(baseState, {
      grid,
      sideOwners: {
        [GameSide.Player]: PLAYER_ID,
        [GameSide.Opponent]: OPPONENT_ID,
      },
      optionalRules: [],
    });
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', visibilityState)).toBe(true);
    expect(visibleUnitsForPlayer(PLAYER_ID, visibilityState)).toEqual([
      'ds-offmap',
      'e-behind',
      'p1',
    ]);
  });

  it('keeps OccupiedLosHexMap live to in-place base grid edits and enforces read-only guards without mutating base grid', () => {
    const grid = makeRadiusGrid(4, [
      makeHex(-1, 1, TerrainType.Clear, 0, 'stale-ds'),
    ]);
    const state = makeGameState([
      makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnit(
        'ds-1',
        GameSide.Opponent,
        { q: 1, r: 0 },
        {
          unitType: UnitType.DROPSHIP,
        },
      ),
      makeUnit('e-south', GameSide.Opponent, { q: 0, r: 2 }),
    ]);

    const ctx = resolveCombatLineOfSightContext({
      grid,
      combatState: state,
      optionalRules: [],
    });

    expect(ctx.grid.hexes.size).toBe(grid.hexes.size);
    expect(ctx.grid.hexes.has('1,0')).toBe(true);
    expect(ctx.grid.hexes.get('1,0')?.occupantId).toBe('ds-1');
    // Every footprint hex carries the ship (Dropship.java:581-589).
    expect(ctx.grid.hexes.get('0,1')?.occupantId).toBe('ds-1');
    expect(ctx.grid.hexes.get('-1,1')?.occupantId).toBeNull();

    // Live in-place mutation of base grid is reflected immediately.
    grid.hexes.set('-1,1', makeHex(-1, 1, TerrainType.Building, 0, 'stale-ds'));
    expect(ctx.grid.hexes.get('-1,1')?.terrain).toBe(TerrainType.Building);
    expect(ctx.grid.hexes.get('-1,1')?.occupantId).toBeNull();

    // Mutating methods on the overlay throw and never modify the base grid.
    expect(() => ctx.grid.hexes.set('1,0', makeHex(1, 0))).toThrow(TypeError);
    expect(() => ctx.grid.hexes.delete('1,0')).toThrow(TypeError);
    expect(() => ctx.grid.hexes.clear()).toThrow(TypeError);
    expect(grid.hexes.get('1,0')?.occupantId).toBeNull();
    expect(grid.hexes.get('-1,1')?.occupantId).toBe('stale-ds');

    // Iteration methods (entries, values, keys, forEach, Symbol.iterator) project overlay consistently.
    const overlaidEntries = new Map(ctx.grid.hexes.entries());
    expect(overlaidEntries.get('1,0')?.occupantId).toBe('ds-1');
    expect(overlaidEntries.get('-1,1')?.occupantId).toBeNull();
    const valuesByKey = new Map(
      Array.from(ctx.grid.hexes.values(), (h) => [coordToKey(h.coord), h]),
    );
    expect(valuesByKey.get('1,0')?.occupantId).toBe('ds-1');
    expect(valuesByKey.get('-1,1')?.occupantId).toBeNull();
    expect(Array.from(ctx.grid.hexes.keys()).length).toBe(grid.hexes.size);
    let forEachDropShipId: string | null | undefined;
    ctx.grid.hexes.forEach((hex, key) => {
      if (key === '1,0') forEachDropShipId = hex.occupantId;
    });
    expect(forEachDropShipId).toBe('ds-1');
    expect(Array.from(ctx.grid.hexes).length).toBe(grid.hexes.size);
  });

  it('supports direct resolveOccupiedLineOfSightContext and buildVisibilityState rosterUnits fallback cleanly', () => {
    const missingGridCtx = resolveOccupiedLineOfSightContext({
      grid: null,
      units: null,
      optionalRules: undefined,
    });
    expect(missingGridCtx.grid.hexes.size).toBe(0);
    expect(missingGridCtx.losOptions).toEqual({});

    const grid = makeRadiusGrid(3);
    const noUnitsCtx = resolveOccupiedLineOfSightContext({
      grid,
      units: null,
      optionalRules: [],
    });
    expect(noUnitsCtx.grid).toBe(grid);
    expect(noUnitsCtx.losOptions).toEqual({ tacOpsLosDiagram: false });

    const rosterOnlyDropShip = makeUnit('ds-roster', GameSide.Opponent, {
      q: 1,
      r: 0,
    });
    expect(
      unitToLosOccupantState(rosterOnlyDropShip, UnitType.DROPSHIP),
    ).toEqual({
      id: 'ds-roster',
      unitType: UnitType.DROPSHIP,
      destroyed: false,
    });

    const visWithRosterAugment = buildVisibilityState(
      makeGameState([
        makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
        rosterOnlyDropShip,
        makeUnit('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
      ]),
      {
        grid,
        sideOwners: {
          [GameSide.Player]: PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_ID,
        },
        optionalRules: [],
        rosterUnits: [{ id: 'ds-roster', unitType: UnitType.DROPSHIP }],
      },
    );
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', visWithRosterAugment)).toBe(
      false,
    );
    expect(canPlayerSeeUnit(PLAYER_ID, 'ds-roster', visWithRosterAugment)).toBe(
      true,
    );
  });

  it('preserves missing grid, omitted-vs-[] optionalRules, stale/despawned occupants, roster-only unitType fallback, and zero fog leaks consistently', () => {
    // 1. Missing grid conservative visibility fallback
    const noGridState = buildVisibilityState(
      makeGameState([
        makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'ds-1',
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            unitType: UnitType.DROPSHIP,
          },
        ),
        makeUnit('e-near', GameSide.Opponent, { q: 3, r: 0 }),
        makeUnit('e-far', GameSide.Opponent, { q: 11, r: 0 }),
      ]),
      {
        sideOwners: {
          [GameSide.Player]: PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_ID,
        },
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
      },
    );
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-near', noGridState)).toBe(true);
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-far', noGridState)).toBe(false);

    // 2. Omitted vs [] vs TAC_OPS_LOS1 parity between visibility and combat projection
    const woodsGrid = makeElevatedMidPathWoodsGrid();
    const woodsUnits = [
      makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnit('e1', GameSide.Opponent, { q: 4, r: 0 }),
    ];
    const woodsBase = makeGameState(woodsUnits);

    for (const [optionalRules, expectedHasLos] of [
      [undefined, false],
      [[], true],
      [['ADVANCED_COMBAT_TAC_OPS_LOS1'], false],
    ] as const) {
      const combatCtx = resolveCombatLineOfSightContext({
        grid: woodsGrid,
        combatState: woodsBase,
        optionalRules,
      });
      const directHasLos = calculateLOS(
        { q: 0, r: 0 },
        { q: 4, r: 0 },
        combatCtx.grid,
        undefined,
        undefined,
        combatCtx.losOptions,
      ).hasLOS;
      const visState = buildVisibilityState(woodsBase, {
        grid: woodsGrid,
        sideOwners: {
          [GameSide.Player]: PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_ID,
        },
        ...(optionalRules !== undefined ? { optionalRules } : {}),
      });
      expect(directHasLos).toBe(expectedHasLos);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e1', visState)).toBe(expectedHasLos);
    }

    // 3. Despawned DropShip leaving stale occupantId (both D=0 and D=1)
    const staleGrid = makeRadiusGrid(4, [
      makeHex(1, 0, TerrainType.Clear, 0, 'despawned-ds'),
    ]);
    const rosterWithDespawned: readonly Pick<IGameUnit, 'id' | 'unitType'>[] = [
      { id: 'despawned-ds', unitType: UnitType.DROPSHIP },
      { id: 'ds-live', unitType: UnitType.DROPSHIP },
    ];
    // D = 0: despawned-ds not in state.units
    const d0State = makeGameState([
      makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnit('e-east', GameSide.Opponent, { q: 2, r: 0 }),
    ]);
    const d0Combat = resolveCombatLineOfSightContext({
      grid: staleGrid,
      combatState: d0State,
      rosterUnits: rosterWithDespawned,
      optionalRules: [],
    });
    expect(
      calculateLOS(
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        d0Combat.grid,
        undefined,
        undefined,
        d0Combat.losOptions,
      ).hasLOS,
    ).toBe(true);
    expect(
      canPlayerSeeUnit(
        PLAYER_ID,
        'e-east',
        buildVisibilityState(d0State, {
          grid: staleGrid,
          sideOwners: {
            [GameSide.Player]: PLAYER_ID,
            [GameSide.Opponent]: OPPONENT_ID,
          },
          optionalRules: [],
        }),
      ),
    ).toBe(true);

    // D = 1 with roster-only unitType fallback + co-located non-DropShip + stale despawned marker
    const d1State = makeGameState([
      makeUnit('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnit(
        'escort-mech',
        GameSide.Opponent,
        { q: -1, r: 1 },
        {
          unitType: UnitType.BATTLEMECH,
        },
      ),
      // unitType omitted on state! Footprint covers (0,1) but not (1,0).
      makeUnit('ds-live', GameSide.Opponent, { q: -1, r: 1 }),
      makeUnit('e-east', GameSide.Opponent, { q: 2, r: 0 }),
      makeUnit('e-south', GameSide.Opponent, { q: 0, r: 2 }),
    ]);
    const sessionSource = {
      currentState: d1State,
      sideOwners: {
        [GameSide.Player]: PLAYER_ID,
        [GameSide.Opponent]: OPPONENT_ID,
      },
      config: {
        mapRadius: 4,
        turnLimit: 10,
        victoryConditions: [],
        fogOfWar: true,
        optionalRules: [],
      },
      units: rosterWithDespawned as IGameSession['units'],
    };

    const sessionCombat = resolveSessionCombatLineOfSightContext(
      sessionSource,
      staleGrid,
    );
    expect(
      calculateLOS(
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        sessionCombat.grid,
        undefined,
        undefined,
        sessionCombat.losOptions,
      ).hasLOS,
    ).toBe(true);
    expect(
      calculateLOS(
        { q: 0, r: 0 },
        { q: 0, r: 2 },
        sessionCombat.grid,
        undefined,
        undefined,
        sessionCombat.losOptions,
      ).hasLOS,
    ).toBe(false);

    const sessionVis = buildSessionVisibilityState(sessionSource, staleGrid);
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-east', sessionVis)).toBe(true);
    expect(canPlayerSeeUnit(PLAYER_ID, 'e-south', sessionVis)).toBe(false);
    expect(canPlayerSeeUnit(PLAYER_ID, 'ds-live', sessionVis)).toBe(true);

    // Fog filtering leaks nothing behind roster-typed grounded DropShip, and spectator stays redacted
    const hiddenHeat: IGameEvent = createHeatGeneratedEvent({
      gameId: d1State.gameId,
      sequence: 10,
      turn: 1,
      phase: GamePhase.Heat,
      unitId: 'e-south',
      amount: 5,
      source: 'weapons',
      newTotal: 5,
    });
    const visibleHeat: IGameEvent = createHeatGeneratedEvent({
      gameId: d1State.gameId,
      sequence: 11,
      turn: 1,
      phase: GamePhase.Heat,
      unitId: 'e-east',
      amount: 3,
      source: 'weapons',
      newTotal: 3,
    });
    expect(
      filterEventForPlayer(hiddenHeat, PLAYER_ID, sessionVis, {
        config: { fogOfWar: true, optionalRules: [] },
      }),
    ).toBeNull();
    expect(
      filterEventForPlayer(visibleHeat, PLAYER_ID, sessionVis, {
        config: { fogOfWar: true, optionalRules: [] },
      }),
    ).toBe(visibleHeat);
    expect(
      filterEventForSpectator(visibleHeat, sessionVis, {
        config: { fogOfWar: true, optionalRules: [] },
      }),
    ).toBeNull();
  });
});
