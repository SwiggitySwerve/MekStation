/**
 * A 'Mech that loses a leg falls at the end of the phase without a roll
 * (MegaMek 48fcb2f64 Mek.destroyLocation, Mek.java:6279-6284).
 */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IPSRResolvedPayload,
  IUnitFellPayload,
} from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { catalogBattle } from './catalogBattle';
import { duel, strike } from './meleeBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const SCORPION = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const CANNON = 'atlas-as7-d-ac-20-1';
const LASERS = ['atlas-as7-d-medium-laser-1', 'atlas-as7-d-medium-laser-2'];
const HIT = [6, 6];
const LEFT_LEG = [4, 5];
// Damage reads the first die of each pair.
const NO_CRITICAL = [1, 1, 1, 1];
const BLOWN_OFF = [6, 6, 6, 6];

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter(
      (event) =>
        event.type === type &&
        (event.payload as { unitId?: string }).unitId === 'target',
    )
    .map(({ payload }) => payload as T);

/** Every piloting check and fall of the target, in the order of the log. */
const checksAndFalls = (events: readonly IGameEvent[]) =>
  events.flatMap(({ type, payload }) => {
    const { unitId, reasonCode } = payload as IUnitFellPayload;
    if (unitId !== 'target') return [];
    if (type === GameEventType.UnitFell) return [`falls: ${reasonCode}`];
    if (type !== GameEventType.PSRResolved) return [];
    const { automaticFailure, roll } = payload as IPSRResolvedPayload;
    return [`${automaticFailure ? 'fails' : `rolls ${roll}`}: ${reasonCode}`];
  });

describe('a lost leg', () => {
  it('fells the unit once, though 20 damage asked for a roll too', () => {
    const { events } = catalogBattle(ATLAS, 3, LOCUST).fire(
      [CANNON],
      [...HIT, ...LEFT_LEG, ...NO_CRITICAL, ...HIT, ...HIT, ...HIT],
    );
    expect(checksAndFalls(events)).toEqual([
      'fails: leg_destroyed',
      'rolls 0: 20+_damage',
      'falls: leg_destroyed',
    ]);
    const [lost] = of<IPSRResolvedPayload>(events, GameEventType.PSRResolved);
    expect(lost).toMatchObject({ roll: 0, reason: 'Leg destroyed' });
  });

  it('fells it when a critical hit blows the leg off', () => {
    const { events } = catalogBattle(ATLAS, 3, LOCUST).fire(LASERS, [
      ...HIT,
      ...LEFT_LEG,
      ...HIT,
      ...LEFT_LEG,
      ...BLOWN_OFF,
    ]);
    expect(checksAndFalls(events)[0]).toBe('fails: leg_destroyed');
    expect(of(events, GameEventType.UnitFell)).toHaveLength(1);
  });

  it.each([
    ['front', [1, 3]],
    ['rear', [4, 5]],
  ])('fells a quad when it is a %s one', (_, leg) => {
    const { events } = catalogBattle(ATLAS, 3, SCORPION).fire(
      [CANNON, ...LASERS],
      [...HIT, ...leg, ...NO_CRITICAL, ...HIT, ...leg, ...HIT, ...leg],
    );
    expect(checksAndFalls(events)[0]).toBe('fails: leg_destroyed');
    expect(of(events, GameEventType.UnitFell)).toHaveLength(1);
  });

  it('fells it when a kick takes the leg off', () => {
    const { events } = strike(duel(ATLAS, LOCUST), 'kick', [6, 6, 1]);
    expect(
      of<IDamageAppliedPayload>(events, GameEventType.DamageApplied)[0],
    ).toMatchObject({ location: 'right_leg', locationDestroyed: true });
    expect(checksAndFalls(events)[0]).toBe('fails: leg_destroyed');
    expect(of(events, GameEventType.UnitFell)).toHaveLength(1);
  });

  it('does not fell a two-legged one that loses an arm', () => {
    const battle = catalogBattle(ATLAS, 3, LOCUST);
    battle.fire([CANNON], [...HIT, 1, 3, ...NO_CRITICAL]);
    battle.nextWeaponPhase();
    // Every die that is not named is a 3.
    expect(checksAndFalls(battle.session.getSession().events)).toEqual([
      'rolls 6: 20+_damage',
    ]);
  });

  // MegaMek has no such roll; a hit actuator or hip still asks for its own.
  it('is what it takes: a leg with damaged structure asks for no roll', () => {
    const { events } = catalogBattle(ATLAS, 3, LOCUST).fire(LASERS, [
      ...HIT,
      ...LEFT_LEG,
      ...HIT,
      ...LEFT_LEG,
      ...NO_CRITICAL,
    ]);
    expect(
      of<IDamageAppliedPayload>(events, GameEventType.DamageApplied).at(-1),
    ).toMatchObject({ location: 'left_leg', structureRemaining: 2 });
    expect(of(events, GameEventType.PSRTriggered)).toEqual([]);
  });

  it('causes no second fall in a later phase or turn', () => {
    const battle = catalogBattle(ATLAS, 3, LOCUST);
    battle.fire([CANNON], [...HIT, ...LEFT_LEG, ...NO_CRITICAL]);
    battle.nextWeaponPhase();
    battle.nextWeaponPhase();
    expect(
      of(battle.session.getSession().events, GameEventType.UnitFell),
    ).toHaveLength(1);
  });
});

// Until 2026-12-25 damaged leg structure asked for a roll of its own.
it('leaves a battle recorded with the old roll as it was', () => {
  const battle = catalogBattle(ATLAS, 3, LOCUST);
  battle.fire(LASERS, [
    ...HIT,
    ...LEFT_LEG,
    ...HIT,
    ...LEFT_LEG,
    ...NO_CRITICAL,
  ]);
  recordEvent(battle.session, ({ id, currentState }, sequence) =>
    createPSRTriggeredEvent({
      gameId: id,
      sequence,
      turn: currentState.turn,
      phase: currentState.phase,
      unitId: 'target',
      reason: 'Leg damage (internal structure exposed)',
      additionalModifier: 0,
      triggerSource: PSRTrigger.LegDamage,
      reasonCode: PSRTrigger.LegDamage,
    }),
  );
  const reopened = () => {
    const { events, id } = battle.session.getSession();
    return hydrateGameSessionFromEvents(
      id,
      JSON.parse(JSON.stringify(events)) as IGameEvent[],
    ).currentState.units.target;
  };
  expect(reopened().pendingPSRs).toMatchObject([
    { reasonCode: PSRTrigger.LegDamage },
  ]);

  // The roll that was due is still made, and its fall is in the replay.
  battle.load([1, 1, 1, 1]);
  battle.nextWeaponPhase();
  const { events } = battle.session.getSession();
  expect(checksAndFalls(events)).toEqual([
    'rolls 2: leg_damage',
    'falls: leg_damage',
  ]);
  expect(reopened()).toMatchObject({ prone: true });
});
