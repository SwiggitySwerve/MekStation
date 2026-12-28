/**
 * Poisonous air wears down those who stay out in it (MegaMek 48fcb2f64
 * TaintedAtmosphereHandler.java:221-318, TaintedAtmosphereRules.java).
 */
import type { AirTaintKind, IHexCoordinate } from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { resolveAirExposure } from '@/utils/gameplay/airExposure';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { catalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SUITED = 'infantry/foot-platoon-laser-xct';
const UNSEALED = 'vehicles/Manticore Heavy Tank';
const SEALED = 'vehicles/Rommel Tank (Sealed)';
const SEALED_CARRIER = "vehicles/Packrat LRPV 'Gespenst'";
const UNSEALED_CARRIER = 'vehicles/Heavy Tracked APC';

/** A battle in which nobody does anything; every die is a 3. */
function waiting(
  unit: string,
  taintKind: AirTaintKind = 'poison',
  building?: IHexCoordinate & { readonly cf: number },
) {
  const { session } = catalogBattle(ATLAS, 10, unit, [], {
    conditions: createEnvironmentalConditions({ taint: 'tainted', taintKind }),
    ...(building && { buildings: [building] }),
  });
  const target = () => session.getSession().currentState.units.target;
  return {
    session,
    target,
    /** Play on until the turn is over. */
    through: (turn: number) => {
      for (let phases = 0; phases < 1000; phases++) {
        const { currentState } = session.getSession();
        if (currentState.turn > turn || target().destroyed) return target();
        session.advancePhase();
      }
      throw new Error(`Turn ${turn} never ended`);
    },
  };
}

it('takes 1D6 of a platoon every turn after 30, not doubled by the air', () => {
  const { session, target, through } = waiting(SUITED);
  const whole = target().structure.platoon!;
  const { combatState } = target();
  if (combatState?.kind !== 'platoon') throw new Error('no platoon');
  const lost = Math.ceil(3 / combatState.state.damageDivisor);
  expect(through(30).structure.platoon).toBe(whole);
  expect(through(31).structure.platoon).toBe(whole - lost);
  expect(through(32).structure.platoon).toBe(whole - 2 * lost);
  expectReloads(session.getSession());
});

it('does nothing of the kind when it is caustic', () => {
  const { target, through } = waiting(SUITED, 'caustic');
  const whole = target().structure.platoon;
  expect(through(32).structure.platoon).toBe(whole);
});

it('does not count the turns in a hardened building', () => {
  const { position } = waiting(SUITED).target();
  const whole = waiting(SUITED).target().structure.platoon!;
  const hardened = waiting(SUITED, 'poison', { ...position, cf: 150 });
  expect(hardened.target().position).toEqual(position);
  expect(hardened.through(32).structure.platoon).toBe(whole);
  const heavy = waiting(SUITED, 'poison', { ...position, cf: 90 });
  expect(heavy.through(32).structure.platoon).toBeLessThan(whole);
});

it('starts to count once the building is gone', () => {
  const { position } = waiting(SUITED).target();
  const { session, through } = waiting(SUITED, 'poison', {
    ...position,
    cf: 150,
  });
  through(31);
  const log = session.getSession();
  const inTheOpen = appendEvent(
    log,
    createTerrainChangedEvent(
      log.id,
      log.events.length,
      log.currentState.turn,
      log.currentState.phase,
      { hex: position, terrain: TerrainType.Clear, reason: 'weapons_fire' },
    ),
  );
  expect(resolveAirExposure(inTheOpen, () => 3)).toBe(inTheOpen);
});

it('kills the crew of an unsealed vehicle after 90 turns', () => {
  const tank = waiting(UNSEALED);
  expect(tank.through(90).destroyed ?? false).toBe(false);
  expect(tank.through(91).combatState).toMatchObject({
    state: { destroyed: true, destructionCause: 'crew_killed' },
  });
  expect(
    tank.session
      .getSession()
      .events.filter(({ type }) => type === GameEventType.UnitDestroyed),
  ).toMatchObject([{ turn: 91, phase: GamePhase.End }]);
  expectReloads(tank.session.getSession());
  expect(waiting(SEALED).through(91).destroyed ?? false).toBe(false);
});

/** The platoon aboard `carrier` from the first turn, both waiting. */
function riding(carrier: string) {
  const { session } = catalogBattle(carrier, 10, ATLAS, [], {
    friend: SUITED,
    conditions: createEnvironmentalConditions({
      taint: 'tainted',
      taintKind: 'poison',
    }),
  });
  const state = () => session.getSession().currentState;
  const reach = (turn: number, phase: GamePhase): void => {
    for (let phases = 0; phases < 1000; phases++) {
      if (state().turn === turn && state().phase === phase) return;
      session.advancePhase();
    }
    throw new Error(`Never reached turn ${turn}, ${phase}`);
  };
  const drive = (kind: 'load' | 'unload'): void => {
    const to = kind === 'load' ? state().units.friend : state().units.attacker;
    session.applyMovement(
      'attacker',
      to.position,
      state().units.attacker.facing,
      kind === 'load' ? MovementType.Walk : MovementType.Stationary,
      undefined,
      undefined,
      { cargo: { kind, unitIds: ['friend'] } },
    );
  };
  // The battle opens in the weapon phase of turn 1.
  reach(2, GamePhase.Movement);
  drive('load');
  const troopers = () =>
    (state().passengers?.friend?.unit ?? state().units.friend).structure
      .platoon;
  return { session, reach, drive, troopers };
}

// TaintedAtmosphereRules.java:316-321.
it('does not count the turns aboard a sealed vehicle', () => {
  const { session, reach, drive, troopers } = riding(SEALED_CARRIER);
  const whole = troopers();
  reach(32, GamePhase.Movement);
  expect(troopers()).toBe(whole);
  drive('unload');
  reach(33, GamePhase.Movement);
  expect(troopers()).toBe(whole);
  expectReloads(session.getSession());
});

it('wears down a platoon aboard an unsealed vehicle', () => {
  const { session, reach, troopers } = riding(UNSEALED_CARRIER);
  const whole = troopers()!;
  reach(31, GamePhase.Movement);
  expect(troopers()).toBe(whole);
  reach(32, GamePhase.Movement);
  expect(troopers()).toBeLessThan(whole);
  expectReloads(session.getSession());
});
