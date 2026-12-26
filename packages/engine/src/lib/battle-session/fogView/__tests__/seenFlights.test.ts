/** Which hexes of an enemy aircraft's flight a side is told. */
import type { IFlightState } from '@/utils/gameplay/aerospace/state';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { unitsPassing } from '@/utils/gameplay/aerospace/flightAttack';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  sessionFireChoice,
  sessionThroughFlight,
} from '@/utils/gameplay/sessionThroughFlight';

import {
  deviceView,
  framesFor,
  hostedFogBattle,
} from './fogBattle.test-helpers';

const GAME = 'flights';
/** Sensors reach ten hexes, and the watching unit stands at r = 5. */
const PATH = [-9, -8, -7, -6, -5, -4, -3].map((r) => ({ q: 0, r }));
const SEEN = PATH.filter(({ r }) => r >= -5);

function event(
  sequence: number,
  type: GameEventType,
  payload: object,
  turn = 1,
): IGameEvent {
  return {
    id: `${sequence}`,
    gameId: GAME,
    sequence,
    timestamp: '2026-12-26T00:00:00.000Z',
    type,
    turn,
    phase: GamePhase.Movement,
    payload: payload as IGameEvent['payload'],
  } as IGameEvent;
}

/** An aircraft known exactly flies in from out of sight. */
function flight(): readonly IGameEvent[] {
  const [created] = hostedFogBattle(GAME);
  const opening = created?.payload as IGameCreatedPayload;
  const start = { 'blue-1': { q: 0, r: 5 }, 'red-1': PATH[0] };
  const units = opening.units.flatMap((unit) => {
    const startHex = start[unit.id as keyof typeof start];
    if (!startHex) return [];
    return unit.id === 'blue-1'
      ? [{ ...unit, startHex }]
      : [
          {
            ...unit,
            startHex,
            unitType: UnitType.AEROSPACE,
            aerospaceInit: {
              maxSI: 8,
              armorByArc: { nose: 20, leftWing: 20, rightWing: 20, aft: 20 },
              heatSinks: 10,
              fuelPoints: 40,
              safeThrust: 6,
              maxThrust: 9,
              altitude: 5,
            },
          },
        ];
  });
  let sequence = 0;
  const next = (type: GameEventType, payload: object) =>
    event(sequence++, type, payload);
  return [
    next(GameEventType.GameCreated, { ...opening, units, hexTerrain: [] }),
    next(GameEventType.GameStarted, { firstSide: GameSide.Player }),
    next(GameEventType.PhaseChanged, {
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    }),
    next(GameEventType.UnitRevealed, { unitId: 'red-1', detail: 'exact' }),
    next(GameEventType.MovementDeclared, {
      unitId: 'red-1',
      from: PATH[0],
      to: PATH.at(-1),
      facing: 3,
      movementType: 'walk',
      path: PATH,
      mpUsed: 6,
      heatGenerated: 0,
      flight: {
        velocity: 6,
        altitude: 5,
        facings: PATH.map((_, index) => (index % 6) as 0),
        straightHexes: 6,
        thrustInOneHex: 0,
      },
    }),
    next(GameEventType.MovementLocked, { unitId: 'red-1' }),
  ];
}

function flightTold(
  audience: GameSide,
  events: readonly IGameEvent[],
): IFlightState | undefined {
  const { state } = deviceView(framesFor(audience, events));
  const { units } = state as unknown as IGameState;
  const combatState = units['red-1']?.combatState;
  return combatState?.kind === 'aero' ? combatState.state.flight : undefined;
}

it('tells the other side only the hexes that were in sight', () => {
  const told = flightTold(GameSide.Player, flight());
  expect(told?.path).toEqual(SEEN);
  expect(told?.facings).toEqual([4, 5, 0]);
});

/** The watching unit goes where the whole flight would be in sight. */
const MOVES_UP = [
  event(6, GameEventType.MovementDeclared, {
    unitId: 'blue-1',
    from: { q: 0, r: 5 },
    to: { q: 0, r: 0 },
    facing: 0,
    movementType: 'walk',
    mpUsed: 5,
    heatGenerated: 0,
  }),
  event(7, GameEventType.MovementLocked, { unitId: 'blue-1' }),
];

it('does not tell the rest when the side moves up afterwards', () => {
  const told = flightTold(GameSide.Player, [...flight(), ...MOVES_UP]);
  expect(told?.path).toEqual(SEEN);
});

it('does not tell the rest in the turns after the aircraft is shot down', () => {
  const told = flightTold(GameSide.Player, [
    ...flight(),
    ...MOVES_UP,
    event(8, GameEventType.UnitDestroyed, {
      unitId: 'red-1',
      cause: 'damage',
    }),
    event(9, GameEventType.TurnStarted, {}, 2),
  ]);
  expect(told?.path).toEqual(SEEN);
});

/** The unit under the flight, further back than its side could see. */
const UNDER_THE_FLIGHT = [
  ...flight(),
  event(6, GameEventType.MovementDeclared, {
    unitId: 'blue-1',
    from: { q: 0, r: 5 },
    to: { q: 0, r: -12 },
    facing: 0,
    movementType: 'walk',
    mpUsed: 5,
    heatGenerated: 0,
  }),
  event(7, GameEventType.MovementLocked, { unitId: 'blue-1' }),
];

/** Where the battle shows the aircraft for a shot, and for its choice. */
function shotAt(
  events: readonly IGameEvent[],
  session = hydrateGameSessionFromEvents(GAME, events),
) {
  const placed: (IHexCoordinate | undefined)[] = [
    sessionFireChoice(session, 'blue-1').session.currentState.units['red-1']
      ?.position,
  ];
  sessionThroughFlight(session, 'blue-1', 'red-1', (shown) => {
    placed.push(shown.currentState.units['red-1']?.position);
    return shown;
  });
  return placed;
}

it('is shot at where the side saw it closest, as its device reckons', () => {
  const { state } = deviceView(framesFor(GameSide.Player, UNDER_THE_FLIGHT));
  const { units } = state as unknown as IGameState;
  const reckoned = unitsPassing(units, 'blue-1', 'red-1')['red-1']?.position;
  expect(reckoned).toEqual(SEEN[0]);
  expect(shotAt(UNDER_THE_FLIGHT)).toEqual([reckoned, reckoned]);
});

it('is shot at by what the side saw since the battle was taken back', () => {
  const before = hydrateGameSessionFromEvents(GAME, UNDER_THE_FLIGHT);
  shotAt([], before);
  // This time the unit goes first and sees the whole flight.
  const [move, lock] = UNDER_THE_FLIGHT.slice(6);
  const again = [...flight().slice(0, 4), move!, lock!, ...flight().slice(4)];
  const { events, currentState } = hydrateGameSessionFromEvents(
    GAME,
    again.map((each, sequence) => ({
      ...each,
      sequence,
      id: sequence < 4 ? each.id : `again-${sequence}`,
    })),
  );
  const after = {
    ...before,
    currentState,
    events: [before.events[0]!, ...events.slice(1)],
  };
  expect(shotAt([], after)).toEqual([PATH[0], PATH[0]]);
});

it('is shot at where it was closest when nothing is hidden', () => {
  const [created, ...rest] = UNDER_THE_FLIGHT;
  const opening = created?.payload as IGameCreatedPayload;
  const config = { ...opening.config, fogOfWar: false };
  const open = { ...created!, payload: { ...opening, config } };
  expect(shotAt([open, ...rest])).toEqual([PATH[0], PATH[0]]);
});

it('tells the owner the whole flight', () => {
  expect(flightTold(GameSide.Opponent, flight())?.path).toEqual(PATH);
});
