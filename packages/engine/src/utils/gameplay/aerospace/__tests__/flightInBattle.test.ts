/**
 * Aircraft over a ground battle: the move, the way off the map and back, the
 * loss of control and the crash (MegaMek 48fcb2f64).
 */
import type {
  Facing,
  IGameSession,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

import { REPLAY_BASELINE_DOMAIN_SCHEMA_PACK } from '@/lib/events/replay/ReplayBaselineDomainRegistry';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IAerospaceCombatState } from '../state';

import { createGameSession } from '../../gameSession';
import { phaseAlternation } from '../../gameSessionActivation';
import { rollSessionControlRolls } from '../../gameSessionControlRolls';
import { stampFoldRevision } from '../../gameState/foldRevision';
import { createHexGrid } from '../../hexGrid';
import { hexDistance, hexesInRange, hexNeighbor } from '../../hexMath';
import { flyAircraft, flyStraightOn } from '../flightAction';
import { appendAircraftCrash } from '../flightCrash';
import { chooseFlight } from '../flightPilot';
import {
  aircraftNewRound,
  entryHexes,
  planFlight,
  type IAircraftOrders,
} from '../flightState';
import { aircraftSitsOut, isOffMap } from '../flightStatus';

const grid = createHexGrid({ radius: 8 });

function battle(
  aero: Partial<IAerospaceCombatState> = {},
  unit: Partial<IUnitGameState> = {},
): IGameSession {
  const crew = { unitRef: 'x', pilotRef: 'p', gunnery: 4, piloting: 5 };
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      { ...crew, id: 'atlas', name: 'A', side: GameSide.Player },
      {
        ...crew,
        id: 'fighter',
        name: 'F',
        side: GameSide.Opponent,
        unitType: UnitType.AEROSPACE,
        aerospaceInit: {
          maxSI: 8,
          armorByArc: { nose: 200, leftWing: 200, rightWing: 200, aft: 200 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 6,
          maxThrust: 9,
          altitude: 5,
        },
      },
    ],
  );
  const { fighter, atlas } = session.currentState.units;
  if (fighter?.combatState?.kind !== 'aero' || !atlas)
    throw new Error('No fighter');
  return withState(session, {
    phase: GamePhase.Movement,
    units: {
      atlas: { ...atlas, position: { q: 0, r: -8 } },
      fighter: {
        ...fighter,
        position: { q: 0, r: 8 },
        facing: 0,
        ...unit,
        combatState: {
          kind: 'aero',
          state: { ...fighter.combatState.state, ...aero },
        },
      },
    },
  });
}

/** The session with a state set by hand, in step with its events. */
function withState(
  session: IGameSession,
  state: Partial<IGameState>,
): IGameSession {
  const currentState = { ...session.currentState, ...state };
  stampFoldRevision(currentState, session.events);
  return { ...session, currentState };
}

function fighterOf(session: IGameSession): IUnitGameState {
  const { fighter } = session.currentState.units;
  if (!fighter) throw new Error('No fighter');
  return fighter;
}

function stateOf(unit: IUnitGameState): IAerospaceCombatState {
  if (unit.combatState?.kind !== 'aero') throw new Error('No aircraft');
  return unit.combatState.state;
}

/** No flight rolls dice unless a test hands it some. */
const noDice = () => {
  throw new Error('Nothing calls for a roll');
};

function fly(
  session: IGameSession,
  orders: IAircraftOrders,
  d6Roller: () => number = noDice,
): IGameSession {
  const flown = flyAircraft(session, 'fighter', orders, grid, d6Roller);
  if (!flown.ok) throw new Error(flown.reason);
  return flown.log;
}

const dice = (...rolls: number[]) => {
  let next = 0;
  return () => rolls[next++] ?? 4;
};

const endRolls = (session: IGameSession) =>
  session.events.filter(({ type }) => type === GameEventType.PSRResolved);

/** Climbs three altitudes, six thrust in its last hex. */
const CLIMB: IAircraftOrders = { velocity: 1, altitude: 8, turns: [] };

const typesAfter = (session: IGameSession, before: IGameSession) =>
  session.events.slice(before.events.length).map(({ type }) => type);

const checksOf = (session: IGameSession) =>
  session.events
    .filter(({ type }) => type === GameEventType.PSRResolved)
    .map(({ payload }) => payload);

describe('hard flying (MovePathHandler.java:2613-2686)', () => {
  it('rolls nothing while structure and pilot bear the thrust of each hex', () => {
    const flown = fly(battle({ currentSI: 6 }), CLIMB);
    expect(checksOf(flown)).toEqual([]);
  });

  it.each([
    ['costs a point of structure', [4, 4], false, 2],
    ['costs nothing when it is passed', [5, 4], true, 3],
  ])('thrust above the structure %s', (_, rolled, passed, currentSI) => {
    const session = battle({ currentSI: 3 });
    const flown = fly(session, CLIMB, dice(...rolled));
    // Piloting 5, 1 for the air, 3 thrust too many.
    expect(checksOf(flown)).toEqual([
      expect.objectContaining({
        reasonCode: 'structural_stress',
        targetNumber: 9,
        passed,
      }),
    ]);
    const fighter = fighterOf(flown);
    expect(stateOf(fighter).currentSI).toBe(currentSI);
    expect(fighter.damageThisPhase ?? 0).toBe(0);
    expect(fighter.destroyed).toBe(false);
  });

  it('counts the speed it had before the move', () => {
    // Safe thrust 6: 13 is one above twice that, 12 is not.
    const slowing = fly(
      battle({ currentSI: 2, currentVelocity: 13 }),
      { velocity: 12, altitude: 8, turns: [] },
      dice(6, 6),
    );
    expect(checksOf(slowing)[0]).toMatchObject({
      reasonCode: 'structural_stress',
      targetNumber: 11,
    });
  });

  it('names no place that was struck', () => {
    const session = battle({ currentSI: 3 });
    const flown = fly(session, CLIMB, dice(1, 1));
    expect(
      flown.events.find(({ type }) => type === GameEventType.DamageApplied)
        ?.payload,
    ).toMatchObject({ location: 'StructuralIntegrity', structureRemaining: 2 });
    expect(stateOf(fighterOf(flown)).armorByArc).toEqual(
      stateOf(fighterOf(session)).armorByArc,
    );
  });

  it('rolls again for the next hex, with the structure that is left', () => {
    const flown = fly(
      battle({ currentSI: 3 }),
      { velocity: 4, altitude: 7, turns: [] },
      dice(1, 1, 1, 1),
    );
    expect(checksOf(flown)).toMatchObject([
      { targetNumber: 7 },
      { targetNumber: 8 },
    ]);
    expect(stateOf(fighterOf(flown)).currentSI).toBe(1);
  });

  it('fires the seat and loses the aircraft with the last point', () => {
    const session = battle({ currentSI: 1 }, { autoEject: true });
    const flown = fly(session, CLIMB, dice(1, 1));
    expect(typesAfter(flown, session).slice(0, 3)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRResolved,
      GameEventType.UnitEjected,
    ]);
    expect(typesAfter(flown, session).slice(-2)).toEqual([
      GameEventType.DamageApplied,
      GameEventType.UnitDestroyed,
    ]);
    expect(fighterOf(flown)).toMatchObject({
      destroyed: true,
      hasEjected: true,
    });
  });

  it.each([
    ['wounds', [5, 6], 5],
    ['spares', [6, 6], 4],
  ])('G-forces above twice the health: the roll %s', (_, rolled, wounds) => {
    const flown = fly(battle({}, { pilotWounds: 4 }), CLIMB, dice(...rolled));
    // 2, 2 thrust too many, 2 for each of the 4 wounds.
    expect(checksOf(flown)).toEqual([
      expect.objectContaining({ reasonCode: 'g_forces', targetNumber: 12 }),
    ]);
    expect(fighterOf(flown).pilotWounds).toBe(wounds);
  });

  it('kills a pilot with one hit left', () => {
    const flown = fly(battle({}, { pilotWounds: 5 }), CLIMB, dice(1, 1));
    expect(fighterOf(flown).destroyed).toBe(true);
    expect(flown.events.at(-1)?.payload).toMatchObject({
      cause: 'pilot_death',
    });
  });

  it('leaves the End phase only the roll for the thrust of the turn', () => {
    const flown = fly(battle({ currentSI: 3 }), CLIMB, dice(1, 1));
    const ended = rollSessionControlRolls(flown, dice(6, 6), grid);
    expect(checksOf(ended).slice(1)).toMatchObject([
      { reason: 'thrust above structural integrity', passed: true },
    ]);
  });

  it('is recorded in a form that a saved battle may hold', () => {
    const session = battle({ currentSI: 3 }, { pilotWounds: 4 });
    const flown = fly(session, CLIMB, dice(1, 1, 1, 1));
    const strain = flown.events.slice(session.events.length + 1);
    expect(strain.map(({ type }) => type)).toEqual([
      GameEventType.PSRResolved,
      GameEventType.DamageApplied,
      GameEventType.PSRResolved,
      GameEventType.PilotHit,
    ]);
    for (const event of strain) {
      const saved = REPLAY_BASELINE_DOMAIN_SCHEMA_PACK.find(
        ({ eventType }) => eventType === event.type,
      )?.schemas.at(-1);
      expect(saved?.parse(event.payload)).toEqual(event.payload);
    }
  });
});

describe('a flight in a battle', () => {
  it('moves the aircraft and keeps its speed, height and path', () => {
    const fighter = fighterOf(
      fly(battle(), { velocity: 1, altitude: 4, turns: [] }),
    );
    expect(fighter.position).toEqual({ q: 0, r: -8 });
    expect(stateOf(fighter)).toMatchObject({
      currentVelocity: 1,
      altitude: 4,
      flight: { thrust: 1, straightHexes: 16, descent: 1 },
    });
    expect(stateOf(fighter).flight?.path).toHaveLength(17);
  });

  it('is made once a turn', () => {
    const flown = fly(battle(), { velocity: 1, altitude: 5, turns: [] });
    expect(
      flyAircraft(
        flown,
        'fighter',
        { velocity: 1, altitude: 5, turns: [] },
        grid,
        noDice,
      ),
    ).toEqual({ ok: false, reason: 'It has flown this turn' });
  });

  it('goes straight on without orders', () => {
    const flown = flyStraightOn(
      battle({ currentVelocity: 1 }),
      'fighter',
      grid,
      noDice,
    );
    expect(fighterOf(flown).position).toEqual({ q: 0, r: -8 });
  });

  it.each([
    [{ outOfControl: true }, {}],
    [{}, { shutdown: true }],
    [{}, { pilotConscious: false }],
  ])('needs a pilot in control: %j %j', (aero, unit) => {
    const session = battle(aero, unit);
    const order = { velocity: 1, altitude: 5, turns: [] };
    expect(flyAircraft(session, 'fighter', order, grid, noDice).ok).toBe(false);
  });
});

describe('off the map and back', () => {
  const left = () =>
    fly(battle({ currentVelocity: 2 }), {
      velocity: 2,
      altitude: 5,
      turns: [],
    });

  it('stays at the edge until the turn ends, then is gone for 2 turns', () => {
    const atEdge = fighterOf(left());
    expect(stateOf(atEdge).flight?.exit).toBe('return');
    expect(isOffMap(atEdge)).toBe(false);
    // 1 + ceil(2 / 4) turns after the new one.
    const away = aircraftNewRound(atEdge, 2);
    expect(stateOf(away)).toMatchObject({
      offMap: true,
      offMapReturnTurn: 4,
      currentVelocity: 2,
    });
    expect(aircraftSitsOut(away, GamePhase.Movement)).toBe(true);
    const back = aircraftNewRound(aircraftNewRound(away, 3), 4);
    expect(aircraftSitsOut(back, GamePhase.Movement)).toBe(false);
    expect(aircraftSitsOut(back, GamePhase.WeaponAttack)).toBe(true);
  });

  it('comes back in at the side it left by', () => {
    const away = { ...fighterOf(left()) };
    const due = aircraftNewRound(aircraftNewRound(away, 2), 4);
    const session = battle();
    const waiting = withState(session, {
      units: { ...session.currentState.units, fighter: due },
    });
    const order = { velocity: 1, altitude: 5, turns: [] };
    expect(flyAircraft(waiting, 'fighter', order, grid, noDice).ok).toBe(false);
    expect(
      flyAircraft(
        waiting,
        'fighter',
        { ...order, entry: { position: { q: 0, r: 8 }, facing: 0 } },
        grid,
        noDice,
      ).ok,
    ).toBe(false);
    expect(entryHexes(due, grid)).toContainEqual({ q: 0, r: -8 });
    const back = fighterOf(
      fly(waiting, {
        ...order,
        entry: { position: { q: 0, r: -8 }, facing: 3 },
      }),
    );
    expect(isOffMap(back)).toBe(false);
    expect(back.position).toEqual({ q: 0, r: 8 });
  });

  const due = (facing: Facing) =>
    fighterOf(battle({ offMap: true, returning: true }, { facing }));

  it.each([0, 1, 2, 5, 8])(
    'may enter only where its heading leads off a map of radius %i',
    (radius) => {
      const center = { q: 0, r: 0 };
      const map = createHexGrid({ radius });
      const over = (hex: { q: number; r: number }) =>
        hexDistance(center, hex) <= radius;
      for (const facing of [0, 1, 2, 3, 4, 5] as const) {
        const unit = due(facing);
        const inwards = ((facing + 3) % 6) as Facing;
        const accepted = hexesInRange(center, radius + 3).filter((position) => {
          const entry = { position, facing: inwards };
          const order = { velocity: 1, altitude: 5, turns: [], entry };
          return planFlight(unit, order, map).ok;
        });
        const atEdge = hexesInRange(center, radius).filter(
          (hex) => !over(hexNeighbor(hex, facing)),
        );
        expect(accepted).toEqual(atEdge);
        expect(accepted).toHaveLength(2 * radius + 1);
        expect(new Set(entryHexes(unit, map))).toEqual(new Set(atEdge));
      }
    },
  );

  it('is brought back by the computer with one look over the map', () => {
    const map = createHexGrid({ radius: 8 });
    const looks = jest.spyOn(map.hexes, 'values');
    const orders = chooseFlight(due(0), [], map);
    expect(orders?.entry?.facing).toBe(3);
    expect(looks).toHaveBeenCalledTimes(1);
  });

  it('is out of the battle at the end of the turn when it leaves for good', () => {
    const gone = fly(battle({ currentVelocity: 2 }), {
      velocity: 2,
      altitude: 5,
      turns: [],
      leaveForGood: true,
    });
    const after = rollSessionControlRolls(gone, dice(), grid);
    expect(fighterOf(after).hasRetreated).toBe(true);
  });
});

it('halves its velocity at the start of a turn', () => {
  const flown = fighterOf(
    fly(battle({ currentVelocity: 3 }, { position: { q: 0, r: 0 } }), {
      velocity: 3,
      altitude: 5,
      turns: [],
    }),
  );
  const { exit: _, ...flight } = stateOf(flown).flight!;
  const over = {
    ...flown,
    combatState: {
      kind: 'aero' as const,
      state: { ...stateOf(flown), flight },
    },
  };
  expect(stateOf(aircraftNewRound(over, 2)).currentVelocity).toBe(1);
});

describe('losing control', () => {
  const stalled = () => fly(battle(), { velocity: 0, altitude: 5, turns: [] });

  it('a stall sinks one altitude and calls for a roll', () => {
    const session = stalled();
    expect(stateOf(fighterOf(session)).altitude).toBe(4);
    const held = rollSessionControlRolls(session, dice(6, 6), grid);
    expect(endRolls(held)).toHaveLength(1);
    expect(stateOf(fighterOf(held))).toMatchObject({ altitude: 4 });
  });

  it('costs 1d6 altitudes', () => {
    const lost = rollSessionControlRolls(stalled(), dice(1, 1, 2), grid);
    expect(stateOf(fighterOf(lost))).toMatchObject({
      altitude: 2,
      outOfControl: true,
    });
  });

  it('crashes at altitude 0', () => {
    const lost = rollSessionControlRolls(stalled(), dice(1, 1, 6), grid);
    const crash = lost.events.find(
      ({ type }) => type === GameEventType.AircraftCrashed,
    );
    // Out of control with room to land: a failure by 10, 100 damage.
    expect(crash?.payload).toMatchObject({ unitId: 'fighter', damage: 100 });
    expect(stateOf(fighterOf(lost))).toMatchObject({
      altitude: 0,
      airborneState: 'grounded',
    });
    const damage = lost.events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => (payload as { damage: number }).damage)
      .reduce((sum, each) => sum + each, 0);
    expect(damage).toBe(100);
  });

  it('is lost when it comes down off the map', () => {
    const session = battle({ altitude: 0 }, { position: { q: 0, r: -8 } });
    const crashed = appendAircraftCrash(session, 'fighter', {
      d6Roller: dice(),
      grid,
    });
    expect(fighterOf(crashed).destroyed).toBe(true);
  });

  it('may still be put down by a pilot in control', () => {
    const session = battle({ altitude: 0, currentVelocity: 0 });
    const landed = appendAircraftCrash(session, 'fighter', {
      d6Roller: dice(1, 1, 5, 5),
      grid,
    });
    expect(
      landed.events.find(({ type }) => type === GameEventType.AircraftCrashed)
        ?.payload,
    ).toMatchObject({ damage: 0, landing: { passed: true, roll: 10 } });
    expect(fighterOf(landed)).toMatchObject({
      destroyed: false,
      position: { q: 0, r: 0 },
    });
  });
});

it('moves ground units first, then small craft, then the other aircraft', () => {
  const { currentState } = battle();
  const [flier] = Object.values(currentState.units).filter(
    ({ combatState }) => combatState?.kind === 'aero',
  );
  const { combatState: _, ...ground } = flier;
  const units = {
    fighter: flier,
    craft: { ...flier, unitType: UnitType.SMALL_CRAFT },
    tank: ground,
    mech: ground,
  } as IGameState['units'];
  const order = (phase: GamePhase) =>
    phaseAlternation({ phase, units }, ['fighter', 'tank'], ['craft', 'mech']);

  expect(order(GamePhase.Movement)).toEqual([
    'tank',
    'mech',
    'craft',
    'fighter',
  ]);
  expect(order(GamePhase.WeaponAttack)).toEqual([
    'fighter',
    'craft',
    'tank',
    'mech',
  ]);
});
