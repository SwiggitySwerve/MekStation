/**
 * A piloting check is rolled at the end of the phase that asked for it, so a
 * 'Mech that falls to weapon fire lies down before the physical attacks
 * (MegaMek 48fcb2f64 TWPhaseEndManager.java:157, 209, 240, 305).
 */
import type { IPSRResolvedPayload } from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  PSRTrigger,
  type IGameEvent,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createDamageAppliedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';

import type { InteractiveSession } from '../InteractiveSession';

import { catalogBattle } from './catalogBattle';
import {
  makePsrFixtureHost,
  PSR_FIXTURE_PLAYER,
} from './InteractiveSession.psrEndFixture.test-helpers';

const unitId = PSR_FIXTURE_PLAYER;
const PHASES = [
  GamePhase.Initiative,
  GamePhase.Movement,
  GamePhase.WeaponAttack,
  GamePhase.PhysicalAttack,
  GamePhase.Heat,
  GamePhase.End,
];

function hostIn(phase: GamePhase): InteractiveSession {
  const host = makePsrFixtureHost();
  for (const _ of PHASES.slice(0, PHASES.indexOf(phase))) host.advancePhase();
  expect(host.getState().phase).toBe(phase);
  return host;
}

const checks = (host: InteractiveSession): readonly IGameEvent[] =>
  host
    .getSession()
    .events.filter(({ type }) => type === GameEventType.PSRResolved);

/** 20 points of damage in the running phase. */
function hurt(host: InteractiveSession, unitId = PSR_FIXTURE_PLAYER): void {
  const { id, events, currentState } = host.getSession();
  host.appendEvent({
    ...createDamageAppliedEvent({
      gameId: id,
      sequence: events.length,
      turn: currentState.turn,
      unitId,
      location: 'center_torso',
      damage: 20,
      armorRemaining: 11,
      structureRemaining: 21,
      locationDestroyed: false,
    }),
    phase: currentState.phase,
  });
}

it.each([GamePhase.Movement, GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
  'rolls for 20 points of damage at the end of the %s phase, once',
  (phase) => {
    const host = hostIn(phase);
    hurt(host);
    host.advancePhase();
    expect(checks(host)).toMatchObject([
      { phase, payload: { unitId, reasonCode: PSRTrigger.PhaseDamage20Plus } },
    ]);
    expect(host.getState().units[unitId]?.pendingPSRs).toEqual([]);
    while (host.getState().turn === 1) host.advancePhase();
    expect(checks(host)).toHaveLength(1);
  },
);

it('rolls for each phase that did 20 points of damage', () => {
  // Seed 7 passes the first of the two rolls.
  const host = hostIn(GamePhase.WeaponAttack);
  hurt(host);
  host.advancePhase();
  expect(checks(host)[0]?.payload).toMatchObject({ passed: true });
  hurt(host);
  host.advancePhase();
  expect(checks(host).map(({ phase }) => phase)).toEqual([
    GamePhase.WeaponAttack,
    GamePhase.PhysicalAttack,
  ]);
});

it.each([GamePhase.Heat, GamePhase.End])(
  'rolls a check asked for in the %s phase before the turn ends',
  (phase) => {
    const host = hostIn(phase);
    const { id, events, currentState } = host.getSession();
    host.appendEvent(
      createPSRTriggeredEvent({
        gameId: id,
        sequence: events.length,
        turn: currentState.turn,
        phase,
        unitId,
        reason: 'Reactor shutdown',
        additionalModifier: 3,
        triggerSource: 'heat_shutdown',
        reasonCode: PSRTrigger.Shutdown,
      }),
    );
    host.advancePhase();
    expect(checks(host)).toMatchObject([
      { phase, payload: { unitId, reasonCode: PSRTrigger.Shutdown } },
    ]);
  },
);

it('has a unit that fell to weapon fire lying down before the physical attacks', () => {
  for (let seed = 1; seed < 60; seed += 1) {
    const host = makePsrFixtureHost(seed);
    host.advancePhase();
    host.advancePhase();
    hurt(host);
    host.advancePhase();
    const [check] = checks(host);
    expect(host.getState().phase).toBe(GamePhase.PhysicalAttack);
    const { passed } = check!.payload as IPSRResolvedPayload;
    expect(host.getState().units[unitId]?.prone ?? false).toBe(!passed);
    if (!passed) return;
  }
  throw new Error('No seed fails the check');
});

it.each([GamePhase.Movement, GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
  'opens the hull of a unit that falls in a vacuum in the same %s phase',
  (phase) => {
    const atlas = 'battlemechs/2-star-league/standard/Atlas AS7-D';
    const { session, load } = catalogBattle(atlas, 5, atlas, [], {
      conditions: createEnvironmentalConditions({ atmosphere: 'vacuum' }),
    });
    while (session.getState().phase !== phase) session.advancePhase();
    hurt(session, 'target');
    const from = session.getSession().events.length;
    // The check reads the first die of each pair and fails on 2; every later
    // roll is a 10, which breaches the location the fall hits.
    load([1, 1, 1, 1, ...Array<number>(60).fill(5)]);
    session.advancePhase();
    const events = session.getSession().events.slice(from);
    const order = events.flatMap(({ type }) =>
      type === GameEventType.UnitFell ||
      type === GameEventType.LocationBreached ||
      type === GameEventType.PhaseChanged
        ? [type]
        : [],
    );
    expect([...new Set(order)]).toEqual([
      GameEventType.UnitFell,
      GameEventType.LocationBreached,
      GameEventType.PhaseChanged,
    ]);
    expect(
      events
        .filter(({ type }) => type === GameEventType.LocationBreached)
        .every((event) => event.phase === phase),
    ).toBe(true);
  },
);
