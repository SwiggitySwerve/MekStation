import { knowledgeAfter } from '@/lib/battle-session/fogView/knowledge';
import {
  Facing,
  MovementType,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import {
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createUnitEjectedEvent } from '@/utils/gameplay/gameEvents';
import { applyUnitEjected } from '@/utils/gameplay/gameState/unitExitState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
} from '@/utils/gameplay/visibility';

type VisibilityTestState = IGameState & {
  readonly grid: IHexGrid;
  readonly sideOwners: Partial<Record<GameSide, string>>;
};

type VisibilityTestUnit = IUnitGameState & {
  readonly sensorRange?: number;
  readonly sensorCheck?: number;
  readonly sensorRangeBrackets?: Partial<
    Record<'short' | 'medium' | 'long', number>
  >;
  readonly activeSensorEcmProfile?:
    | 'standard-active-probe'
    | 'bloodhound'
    | 'light-active-probe'
    | 'vehicle-radar'
    | 'none';
};

const PLAYER_ID = 'pid_a';
const OPPONENT_ID = 'pid_b';

function makeUnit(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
  overrides: Partial<VisibilityTestUnit> = {},
): VisibilityTestUnit {
  return {
    id,
    side,
    position,
    facing: Facing.North,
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

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation: number = 0,
): IHex {
  return {
    coord: { q, r },
    occupantId: null,
    terrain,
    elevation,
  };
}

function makeGrid(hexes: readonly IHex[]): IHexGrid {
  const hexMap = new Map<string, IHex>();

  for (const hex of hexes) {
    hexMap.set(coordToKey(hex.coord), hex);
  }

  return {
    config: { radius: 12 },
    hexes: hexMap,
  };
}

function makeClearLineGrid(qMin: number, qMax: number): IHexGrid {
  const hexes: IHex[] = [];

  for (let q = qMin; q <= qMax; q++) {
    hexes.push(makeHex(q, 0));
  }

  return makeGrid(hexes);
}

function makeState(
  units: readonly VisibilityTestUnit[],
  grid: IHexGrid = makeClearLineGrid(0, 12),
): VisibilityTestState {
  const unitMap: Record<string, IUnitGameState> = {};

  for (const unit of units) {
    unitMap[unit.id] = unit;
  }

  return {
    gameId: 'game-visibility',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: unitMap,
    turnEvents: [],
    grid,
    sideOwners: {
      [GameSide.Player]: PLAYER_ID,
      [GameSide.Opponent]: OPPONENT_ID,
    },
  };
}

describe('fog-of-war unit visibility helpers', () => {
  it('returns true for adjacent enemy units with clear LOS', () => {
    const state = makeState([
      makeUnit('player-scout', GameSide.Player, { q: 0, r: 0 }),
      makeUnit('enemy-adjacent', GameSide.Opponent, { q: 1, r: 0 }),
    ]);

    expect(canPlayerSeeUnit(PLAYER_ID, 'enemy-adjacent', state)).toBe(true);
  });

  it('returns false when cumulative terrain density interrupts LOS', () => {
    const grid = makeGrid([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.HeavyWoods),
      makeHex(2, 0, TerrainType.LightWoods),
      makeHex(3, 0),
    ]);
    const state = makeState(
      [
        makeUnit('player-scout', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('enemy-hidden', GameSide.Opponent, { q: 3, r: 0 }),
      ],
      grid,
    );

    expect(canPlayerSeeUnit(PLAYER_ID, 'enemy-hidden', state)).toBe(false);
  });

  it('honors the default sensor range boundary', () => {
    const state = makeState([
      makeUnit('player-scout', GameSide.Player, { q: 0, r: 0 }),
      makeUnit('enemy-at-boundary', GameSide.Opponent, { q: 10, r: 0 }),
      makeUnit('enemy-beyond-boundary', GameSide.Opponent, { q: 11, r: 0 }),
    ]);

    expect(canPlayerSeeUnit(PLAYER_ID, 'enemy-at-boundary', state)).toBe(true);
    expect(canPlayerSeeUnit(PLAYER_ID, 'enemy-beyond-boundary', state)).toBe(
      false,
    );
  });

  it('applies enemy iNarc ECM pods to bracketed sensor contacts', () => {
    const bracketedScout = {
      sensorCheck: 6,
      sensorRangeBrackets: {
        short: 3,
        medium: 6,
        long: 10,
      },
      activeSensorEcmProfile: 'standard-active-probe' as const,
    };
    const clearState = makeState([
      makeUnit('player-scout', GameSide.Player, { q: 0, r: 0 }, bracketedScout),
      makeUnit('enemy-at-medium-sensor', GameSide.Opponent, { q: 6, r: 0 }),
    ]);
    const inarcEcmState = makeState([
      makeUnit(
        'player-scout',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          ...bracketedScout,
          iNarcPods: [{ teamId: GameSide.Opponent, podType: 'ecm' }],
        },
      ),
      makeUnit('enemy-at-medium-sensor', GameSide.Opponent, { q: 6, r: 0 }),
    ]);

    expect(
      canPlayerSeeUnit(PLAYER_ID, 'enemy-at-medium-sensor', clearState),
    ).toBe(true);
    expect(
      canPlayerSeeUnit(PLAYER_ID, 'enemy-at-medium-sensor', inarcEcmState),
    ).toBe(false);
  });

  it('always returns true for own units regardless of combat state', () => {
    const state = makeState([
      makeUnit(
        'own-disabled',
        GameSide.Player,
        { q: 11, r: 0 },
        {
          destroyed: true,
          prone: true,
          shutdown: true,
        },
      ),
    ]);

    expect(canPlayerSeeUnit(PLAYER_ID, 'own-disabled', state)).toBe(true);
  });

  it('returns sorted unique aggregate visible unit ids', () => {
    const state = makeState([
      makeUnit('zeta-own', GameSide.Player, { q: 0, r: 0 }),
      makeUnit('alpha-own', GameSide.Player, { q: 0, r: 1 }),
      makeUnit('beta-enemy', GameSide.Opponent, { q: 1, r: 0 }),
      makeUnit('omega-hidden', GameSide.Opponent, { q: 11, r: 0 }),
    ]);

    expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual([
      'alpha-own',
      'beta-enemy',
      'zeta-own',
    ]);
  });
});

/**
 * Co-op: two seats assigned to one side observe through every unit on it.
 * Observation only; command authority and actor-only delivery are separate.
 */
describe('shared-side observation from side assignments', () => {
  const sharedSideUnits = () => [
    makeUnit('host-unit', GameSide.Player, { q: 0, r: 0 }, { sensorRange: 3 }),
    makeUnit('guest-unit', GameSide.Player, { q: 1, r: 0 }, { sensorRange: 3 }),
    makeUnit(
      'enemy-near',
      GameSide.Opponent,
      { q: 4, r: 0 },
      { sensorRange: 1 },
    ),
    makeUnit(
      'enemy-far',
      GameSide.Opponent,
      { q: 9, r: 0 },
      { sensorRange: 1 },
    ),
  ];

  function assignedState(
    sideAssignments: readonly { playerId: string; side: string }[],
    units = sharedSideUnits(),
  ): IGameState {
    const { sideOwners: _sideOwners, ...base } = makeState(units);
    return { ...base, sideAssignments } as IGameState;
  }

  const coop = [
    { playerId: 'host', side: GameSide.Player },
    { playerId: 'guest', side: GameSide.Player },
    { playerId: 'rival', side: GameSide.Opponent },
  ];

  it('lets the second seat see its own and its teammate units', () => {
    const state = assignedState(coop);
    expect(canPlayerSeeUnit('guest', 'guest-unit', state)).toBe(true);
    expect(canPlayerSeeUnit('guest', 'host-unit', state)).toBe(true);
  });

  it('grants each seat a contact any unit on the side observes, and nothing more', () => {
    const state = assignedState(coop);
    // Only guest-unit (distance 3) has enemy-near in range; host-unit is at 4.
    for (const seat of ['host', 'guest']) {
      expect(canPlayerSeeUnit(seat, 'enemy-near', state)).toBe(true);
      expect(canPlayerSeeUnit(seat, 'enemy-far', state)).toBe(false);
    }
    expect(visibleUnitsForPlayer('guest', state)).toEqual([
      'enemy-near',
      'guest-unit',
      'host-unit',
    ]);
  });

  it('gives the other side, a spectator and an unassigned id no shared view', () => {
    const state = assignedState(coop);
    expect(visibleUnitsForPlayer('rival', state)).toEqual([
      'enemy-far',
      'enemy-near',
    ]);
    for (const outsider of ['__spectator__', 'watcher']) {
      expect(visibleUnitsForPlayer(outsider, state)).toEqual([]);
    }
  });

  it('shows a player who holds several sides what each of them sees', () => {
    const state = assignedState([
      ...coop,
      { playerId: 'rival', side: GameSide.Player },
    ]);
    expect(visibleUnitsForPlayer('rival', state)).toEqual([
      'enemy-far',
      'enemy-near',
      'guest-unit',
      'host-unit',
    ]);
  });

  it('keeps an explicit side owner exclusive', () => {
    const state = {
      ...assignedState(coop),
      sideOwners: { [GameSide.Player]: 'host' },
    } as IGameState;
    expect(canPlayerSeeUnit('host', 'guest-unit', state)).toBe(true);
    expect(canPlayerSeeUnit('guest', 'guest-unit', state)).toBe(false);
  });
});

/** An aircraft that flew from one hex to another this turn. */
function flown(
  from: number,
  to: number,
  overrides: Partial<VisibilityTestUnit> = {},
): VisibilityTestUnit {
  const path = Array.from({ length: to - from + 1 }, (_, index) => ({
    q: from + index,
    r: 0,
  }));
  return makeUnit(
    'aircraft',
    GameSide.Opponent,
    { q: to, r: 0 },
    {
      combatState: {
        kind: 'aero',
        state: {
          altitude: 5,
          airborneState: 'airborne',
          flight: { path, facings: path.map(() => 1) },
        },
      } as unknown as IUnitGameState['combatState'],
      ...overrides,
    },
  );
}

describe('sight of an aircraft that passed (MegaMek Compute.java:4523-4528)', () => {
  const sees = (
    aircraft: VisibilityTestUnit,
    grid: IHexGrid = makeClearLineGrid(0, 20),
    observer = makeUnit('own', GameSide.Player, { q: 0, r: 0 }),
  ) => {
    const state = {
      ...makeState([observer, aircraft], grid),
      flightSight: true as const,
    };
    const one = canPlayerSeeUnit(PLAYER_ID, aircraft.id, state);
    expect(visibleUnitsForPlayer(PLAYER_ID, state).includes(aircraft.id)).toBe(
      one,
    );
    return one;
  };

  it('measures from the closest hex of its flight, up to where it is now', () => {
    expect(sees(flown(5, 18))).toBe(true);
    expect(sees(flown(11, 18))).toBe(false);
  });

  it('still needs a clear line to where it is now', () => {
    const hidden = makeGrid(
      Array.from({ length: 21 }, (_, q) =>
        makeHex(q, 0, TerrainType.Clear, q === 15 ? 20 : 0),
      ),
    );
    expect(sees(flown(5, 18), hidden)).toBe(false);
  });

  it('measures a wreck from where it lies, whatever it flew before', () => {
    expect(sees(flown(5, 18, { destroyed: true }))).toBe(false);
  });

  it('gives another aircraft no such help', () => {
    const observer = { ...flown(0, 0), id: 'own', side: GameSide.Player };
    expect(sees(flown(5, 18), undefined, observer)).toBe(false);
  });
});

it('sees nothing through an own unit that is out of the battle', () => {
  const enemy = makeUnit('enemy', GameSide.Opponent, { q: 1, r: 0 });
  for (const out of [{ destroyed: true }, { hasRetreated: true }]) {
    const own = makeUnit('own', GameSide.Player, { q: 0, r: 0 }, out);
    const state = { ...makeState([own, enemy]), flightSight: true as const };
    expect(canPlayerSeeUnit(PLAYER_ID, 'enemy', state)).toBe(false);
    expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['own']);
  }
});

it('an ejected pilot cannot spot an aircraft along its path for the side', () => {
  const own = makeUnit('own', GameSide.Player, { q: 0, r: 0 });
  const other = makeUnit('other', GameSide.Player, { q: -18, r: 0 });
  const aircraft = flown(5, 18);
  const state = makeState([own, other, aircraft], makeClearLineGrid(-18, 20));
  const ejected = applyUnitEjected(state, {
    unitId: 'own',
    turn: 1,
    reason: 'player_declared',
  });
  const board = { ...state, ...ejected, flightSight: true as const };
  const event = createUnitEjectedEvent(
    state.gameId,
    1,
    1,
    state.phase,
    'own',
    'player_declared',
  );
  expect(
    canPlayerSeeUnit(PLAYER_ID, aircraft.id, { ...state, flightSight: true }),
  ).toBe(true);
  expect(canPlayerSeeUnit(PLAYER_ID, aircraft.id, board)).toBe(false);
  expect(visibleUnitsForPlayer(PLAYER_ID, board)).not.toContain(aircraft.id);
  expect(
    knowledgeAfter({}, event, board)[GameSide.Player]?.[aircraft.id]?.seen,
  ).not.toBe(true);
});
