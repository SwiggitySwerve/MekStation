/**
 * An aircraft on the ground that takes off straight up (MegaMek 48fcb2f64
 * IAero.java:441-497, :762-785, TWGameManager.java:9029-9115).
 */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAircraftCrashedPayload,
  type IDamageAppliedPayload,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IPSRResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { applyAerospaceCritical } from '@/utils/gameplay/aerospace/criticalHits';
import { flyAircraft } from '@/utils/gameplay/aerospace/flightAction';
import { aeroState } from '@/utils/gameplay/aerospace/flightStatus';
import {
  chooseTakeOff,
  planRunwayTakeOff,
  takeOffStrip,
  planVerticalTakeOff,
  takeOffDamage,
} from '@/utils/gameplay/aerospace/takeOff';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { applyAircraftCrashed } from '@/utils/gameplay/gameState/aircraftCrash';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { createHexGrid, setTerrain } from '@/utils/gameplay/hexGrid';
import { hexNeighbor } from '@/utils/gameplay/hexMath';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STUKA = 'aerospace/Stuka STU-K5';
const ORDERS = {
  velocity: 1,
  altitude: 1,
  turns: [],
  takeOff: 'vertical',
} as const;

/** A battle in its first Movement phase with `file` on the ground. */
function landedBattle(file = STUKA, dice: readonly number[] = []) {
  const flier = adapted(file, GameSide.Player, 'flier');
  const session = new GameEngine({
    seed: 5,
    mapRadius: 8,
    turnLimit: 6,
  }).createInteractiveSession(
    [{ ...flier, aerospaceInit: { ...flier.aerospaceInit!, altitude: 0 } }],
    [adapted(ATLAS, GameSide.Opponent, 'foe')],
    [pilot('flier', GameSide.Player), pilot('foe', GameSide.Opponent)],
  );
  while (session.getState().phase !== GamePhase.Movement)
    session.advancePhase();
  const queue = [...dice];
  (session as unknown as { d6Roller: () => number }).d6Roller = () =>
    queue.shift() ?? 1;
  return session;
}

const flierOf = (session: InteractiveSession): IUnitGameState =>
  session.getSession().currentState.units.flier!;

function payloads<T>(session: IGameSession, type: GameEventType): T[] {
  return session.events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as T)
    .filter((payload) => (payload as { unitId: string }).unitId === 'flier');
}

/** The unit with a changed combat state. */
function having(
  unit: IUnitGameState,
  change: Partial<NonNullable<ReturnType<typeof aeroState>>>,
): IUnitGameState {
  return {
    ...unit,
    combatState: { kind: 'aero', state: { ...aeroState(unit)!, ...change } },
  };
}

const flat = createHexGrid({ radius: 8 });
const targetOf = (unit: IUnitGameState, grid = flat) => {
  const plan = planVerticalTakeOff(unit, {}, grid);
  return plan.ok ? plan.targetNumber : plan.reason;
};

describe('the roll', () => {
  const unit = flierOf(landedBattle());

  it('is piloting and 2 for a fighter, without the 1 for flying in air', () => {
    expect(targetOf(unit)).toBe(7);
  });

  it.each([
    ['avionics hits', having(unit, { avionicsHits: 2 }), 9],
    ['damaged landing gear', having(unit, { gearHit: true }), 8],
    ['damaged thrusters', having(unit, { thrusterHits: 1 }), 10],
    ['pilot wounds', { ...unit, pilotWounds: 1 }, 8],
    ['one thrust', having(unit, { thrustPenalty: 4 }), /needs 2 thrust/],
    ['a shutdown', { ...unit, shutdown: true }, /shut down/],
    ['a knocked out pilot', { ...unit, pilotConscious: false }, /unconscious/],
    ['flying already', having(unit, { altitude: 3 }), /on the ground/],
  ] as const)('counts %s', (_name, changed, expected) => {
    if (typeof expected === 'number') expect(targetOf(changed)).toBe(expected);
    else expect(targetOf(changed)).toMatch(expected);
  });

  it('is easier on pavement and harder in a crater', () => {
    const { position } = unit;
    expect(
      targetOf(unit, setTerrain(flat, position, TerrainType.Pavement)),
    ).toBe(6);
    const hexes = new Map(flat.hexes);
    for (const facing of [0, 1, 2, 3, 4, 5] as const) {
      const { q, r } = hexNeighbor(position, facing);
      const hex = hexes.get(`${q},${r}`);
      if (hex) hexes.set(`${q},${r}`, { ...hex, elevation: 1 });
    }
    expect(targetOf(unit, { ...flat, hexes })).toBe(10);
  });

  it('counts landing gear and thruster criticals', () => {
    const state = aeroState(unit)!;
    expect(applyAerospaceCritical(state, 'gear').gearHit).toBe(true);
    expect(applyAerospaceCritical(state, 'leftThruster').thrusterHits).toBe(1);
  });

  it('needs VSTOL gear on a conventional fighter', () => {
    const plain = flierOf(landedBattle('aerospace/Boomerang Spotter Plane'));
    const vstol = flierOf(landedBattle('aerospace/Guardian Fighter C'));
    expect(targetOf(plain)).toMatch(/VSTOL/);
    expect(targetOf(vstol)).toBe(7);
  });
});

/**
 * Against 7+: dice in order are the first roll, the second one where a miss by
 * 3 or 4 gives it, then hit locations and criticals.
 */
it.each([
  ['a hit', [3, 4], { flies: true, gear: false, damage: 0, rolls: 1 }],
  ['a miss by 2', [2, 3], { flies: true, gear: true, damage: 0, rolls: 1 }],
  [
    'a miss by 4 and a good second roll',
    [1, 2, 2, 3],
    { flies: true, gear: true, damage: 0, rolls: 2 },
  ],
  [
    'a miss by 4 and a bad second roll',
    [1, 2, 2, 2],
    { flies: false, gear: true, damage: 20, rolls: 2 },
  ],
  ['a miss by 5', [1, 1], { flies: false, gear: true, damage: 50, rolls: 1 }],
] as const)('takes off or not: %s', (_name, dice, expected) => {
  const session = landedBattle(STUKA, dice);
  const from = flierOf(session).position;
  session.fly('flier', ORDERS);

  const unit = flierOf(session);
  const state = aeroState(unit)!;
  const log = session.getSession();
  expect(unit.position).toEqual(from);
  expect(state.gearHit === true).toBe(expected.gear);
  expect(state).toMatchObject(
    expected.flies
      ? { altitude: 1, currentVelocity: 1, airborneState: 'airborne' }
      : { altitude: 0, currentVelocity: 0, airborneState: 'grounded' },
  );
  expect(payloads(log, GameEventType.PSRResolved)).toHaveLength(expected.rolls);
  const [move] = payloads<IMovementDeclaredPayload>(
    log,
    GameEventType.MovementDeclared,
  );
  expect(move?.takeOff?.failed === true).toBe(!expected.flies);
  const hits = payloads<IDamageAppliedPayload>(
    log,
    GameEventType.DamageApplied,
  );
  // In groups of 5, on the rear of the aircraft.
  expect(hits).toHaveLength(expected.damage / 5);
  // Its move is over either way.
  session.fly('flier', ORDERS);
  expect(session.getSession().events).toHaveLength(log.events.length);
  expect(hydrateGameSessionFromEvents(log.id, log.events).currentState).toEqual(
    log.currentState,
  );
});

it.each([
  [2, false, 0],
  [3, false, 20],
  [4, true, 0],
  [5, false, 50],
  [6, false, 100],
  [9, false, 100],
] as const)(
  'misses by %i: second roll %s, %i damage',
  (margin, second, damage) => {
    expect(takeOffDamage(margin, second)).toBe(damage);
  },
);

it('takes its bombs aboard as it takes off', () => {
  const session = landedBattle(STUKA, [6, 6]);
  session.fly('flier', { ...ORDERS, bombs: { he: 5, cluster: 0 } });
  expect(aeroState(flierOf(session))).toMatchObject({
    altitude: 1,
    bombs: { he: 5 },
  });
});

it('takes no bombs aboard once it came down in the battle', () => {
  const session = landedBattle();
  const state = session.getSession().currentState;
  const { units } = applyAircraftCrashed(state, {
    unitId: 'flier',
    position: flierOf(session).position,
  } as IAircraftCrashedPayload);
  const bombs = { he: 1, cluster: 0 };
  expect(planVerticalTakeOff(flierOf(session), { bombs }, flat).ok).toBe(true);
  expect(planVerticalTakeOff(units.flier!, { bombs }, flat)).toMatchObject({
    reason: 'It takes no bombs aboard now',
  });
  expect(planVerticalTakeOff(units.flier!, {}, flat).ok).toBe(true);
});

describe('a runway', () => {
  const long = createHexGrid({ radius: 24 });
  const session = landedBattle();
  const unit = flierOf(session);
  const strip = takeOffStrip(unit, 'runway');
  /** The battle with the Atlas in `hex`. */
  const withFoeAt = (hex: IHexCoordinate): IGameSession => {
    const battle = session.getSession();
    const { units } = battle.currentState;
    const currentState = {
      ...battle.currentState,
      units: { ...units, foe: { ...units.foe!, position: hex } },
    };
    stampFoldRevision(currentState, battle.events);
    return { ...battle, currentState };
  };
  const log = withFoeAt(hexNeighbor(strip[9]!, 1));
  const plan = (grid: IHexGrid, flier = unit) =>
    planRunwayTakeOff(log, flier, {}, grid);

  it('is 20 hexes, or 10 with gear for short ones', () => {
    expect(strip).toHaveLength(20);
    expect(takeOffStrip(having(unit, { stol: true }), 'runway')).toHaveLength(
      10,
    );
    expect(plan(long)).toEqual({ ok: true, strip });
    expect(plan(flat)).toMatchObject({ ok: false });
  });

  it.each([
    [TerrainType.LightWoods, false],
    [TerrainType.Rough, false],
    [TerrainType.Pavement, true],
    [TerrainType.Swamp, true],
  ] as const)('over %s: %s', (type, ok) => {
    const made = plan(setTerrain(long, strip[4]!, type));
    expect(made.ok).toBe(ok);
    if (!made.ok)
      expect(made).toMatchObject({
        reason: 'It needs 20 hexes ahead, and at hex 5 the ground is not clear',
        obstacle: { hex: strip[4] },
      });
  });

  it('is blocked by a unit on it, not by one beside it', () => {
    expect(
      planRunwayTakeOff(withFoeAt(strip[9]!), unit, {}, long),
    ).toMatchObject({ obstacle: { hex: strip[9] } });
    expect(plan(long).ok).toBe(true);
  });

  it('is not for an aircraft without thrust', () => {
    expect(plan(long, having(unit, { thrustPenalty: 20 }))).toMatchObject({
      reason: 'It has no thrust',
    });
  });

  it('is what the computer takes first', () => {
    expect(chooseTakeOff(log, unit, long)).toEqual({
      ...ORDERS,
      takeOff: 'runway',
    });
  });

  it('takes it into the air without a roll, past what stands beside', () => {
    const flown = flyAircraft(
      log,
      'flier',
      { ...ORDERS, takeOff: 'runway' },
      long,
      () => {
        throw new Error('no die is rolled');
      },
    );
    if (!flown.ok) throw new Error(flown.reason);
    const after = flown.log.currentState.units.flier!;
    expect(after.position).toEqual(strip.at(-1));
    expect(aeroState(after)).toMatchObject({
      altitude: 1,
      currentVelocity: 1,
      airborneState: 'airborne',
      // It flew over nothing it could strike on the way.
      flight: { path: [strip.at(-1)] },
    });
    // The Atlas was put aside by hand, so only the aircraft is compared.
    expect(
      hydrateGameSessionFromEvents(flown.log.id, flown.log.events).currentState
        .units.flier,
    ).toEqual(after);
  });
});

describe('the computer', () => {
  it('takes off straight up at better than even odds only', () => {
    const battle = landedBattle();
    const unit = flierOf(battle);
    const choose = (flier: IUnitGameState, grid: IHexGrid) =>
      chooseTakeOff(battle.getSession(), flier, grid);
    expect(choose(unit, flat)).toEqual(ORDERS);
    expect(choose({ ...unit, pilotWounds: 1 }, flat)).toBeUndefined();
    expect(choose(having(unit, { altitude: 1 }), flat)).toBeUndefined();
  });

  it('gets a landed fighter into the air in a whole battle', () => {
    const session = landedBattle(STUKA, [6, 6]);
    while (!session.isGameOver()) runSpectatorTurn(session);
    const log = session.getSession();
    const [roll] = payloads<IPSRResolvedPayload>(
      log,
      GameEventType.PSRResolved,
    );
    expect(roll).toMatchObject({ reasonCode: 'take_off', targetNumber: 7 });
    expect(
      hydrateGameSessionFromEvents(log.id, log.events).currentState,
    ).toEqual(log.currentState);
  });
});
