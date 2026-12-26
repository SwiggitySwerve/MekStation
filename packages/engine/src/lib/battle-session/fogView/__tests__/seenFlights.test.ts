/** Which hexes of an enemy aircraft's flight a side is told. */
import type { IFlightState } from '@/utils/gameplay/aerospace/state';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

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
): IGameEvent {
  return {
    id: `${sequence}`,
    gameId: GAME,
    sequence,
    timestamp: '2026-12-26T00:00:00.000Z',
    type,
    turn: 1,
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

it('does not tell the rest when the side moves up afterwards', () => {
  const movedUp = [
    ...flight(),
    event(100, GameEventType.MovementDeclared, {
      unitId: 'blue-1',
      from: { q: 0, r: 5 },
      to: { q: 0, r: 0 },
      facing: 0,
      movementType: 'walk',
      mpUsed: 5,
      heatGenerated: 0,
    }),
    event(101, GameEventType.MovementLocked, { unitId: 'blue-1' }),
  ];
  expect(flightTold(GameSide.Player, movedUp)?.path).toEqual(SEEN);
});

it('tells the owner the whole flight', () => {
  expect(flightTold(GameSide.Opponent, flight())?.path).toEqual(PATH);
});
