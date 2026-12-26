/**
 * Caustic and poisonous air that gets in through a hole (MegaMek 48fcb2f64
 * TaintedAtmosphereRules.java, TaintedAtmosphereHandler.java and
 * TWGameManager.java:8938, 23662-23830).
 */
import type {
  AirTaint,
  AirTaintKind,
  IGameCreatedPayload,
  IGameSession,
  IPilotHitPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { CORE_CONSCIOUSNESS } from '@/utils/gameplay/coreRules';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createDamageAppliedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { withHullBreaches } from '@/utils/gameplay/hullBreach';
import { livingTroopers } from '@/utils/gameplay/infantry/smallUnitLocations';

import { catalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CAVALIER = 'battlearmor/Cavalier Battle Armor [Laser](Sqd4)';
const ELEMENTAL = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const FIGHTER = 'aerospace/Ahab AHB-443';
/** May fight in toxic air. */
const SEALED = 'vehicles/Rommel Tank (Sealed)';

interface IWound {
  readonly source?: IPilotHitPayload['source'];
  readonly wounds?: number;
  readonly die?: number;
  readonly rules?: string[];
}

const battle = (
  target: string,
  taint?: AirTaint,
  taintKind?: AirTaintKind,
  optionalRules: string[] = [],
) =>
  catalogBattle(ATLAS, 3, target, optionalRules, {
    conditions: createEnvironmentalConditions({ taint, taintKind }),
  });

/** One hit that leaves `armor` there, then dice that all show `die`. */
function struck(
  session: IGameSession,
  location: string,
  { armor = 5, die = 1 } = {},
) {
  const from = session.events.length;
  const { turn, phase } = session.currentState;
  const hit = appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: from,
      turn,
      phase,
      unitId: 'target',
      location,
      damage: 5,
      armorRemaining: armor,
      structureRemaining: 5,
      locationDestroyed: false,
    }),
  );
  let drawn = 0;
  const after = withHullBreaches(hit, from, () => {
    drawn++;
    return die;
  });
  const { target } = after.currentState.units;
  expectReloads(after);
  return {
    after,
    target,
    drawn,
    breached: target.componentDamage?.breachedLocations ?? [],
    stunned:
      target.combatState?.kind === 'vehicle'
        ? target.combatState.state.motive.crewStunnedPhases
        : undefined,
    causes: after.events
      .slice(from)
      .filter(({ type }) => type === GameEventType.UnitDestroyed)
      .map(({ payload }) => (payload as IUnitDestroyedPayload).cause),
  };
}

describe('a hole in a vehicle', () => {
  it.each<[AirTaint, AirTaintKind, 'killed' | 'stunned' | 'unharmed']>([
    ['toxic', 'poison', 'killed'],
    ['toxic', 'caustic', 'killed'],
    ['tainted', 'caustic', 'stunned'],
    ['tainted', 'poison', 'unharmed'],
  ])('in %s air, %s: the crew is %s', (taint, kind, outcome) => {
    const start = battle(SEALED, taint, kind).session.getSession();
    const bare = struck(start, 'front', { armor: 0 });
    expect(bare.drawn).toBe(0);
    expect(bare.breached).toEqual(outcome === 'unharmed' ? [] : ['front']);
    expect(bare.target.destroyed ?? false).toBe(outcome === 'killed');
    expect(bare.causes).toEqual(outcome === 'killed' ? ['damage'] : []);
    expect(bare.stunned).toBe(outcome === 'stunned' ? 2 : 0);

    // An armored location rolls, 10 or more for a hole.
    expect(struck(start, 'front', { die: 4 }).breached).toEqual([]);
    const rolled = struck(start, 'front', { die: 5 });
    expect(rolled.breached).toEqual(bare.breached);
    expect(rolled.drawn).toBe(outcome === 'unharmed' ? 0 : 2);
  });

  it('stuns the crew once a location', () => {
    const { session } = battle(SEALED, 'tainted', 'caustic');
    const first = struck(session.getSession(), 'front', { armor: 0 });
    const again = struck(first.after, 'front', { armor: 0 });
    expect(again.stunned).toBe(2);
    expect(struck(again.after, 'left', { armor: 0 }).stunned).toBe(3);
  });

  it('is never made in a VTOL', () => {
    const { session } = battle(
      'vehicles/Bishop Transport VTOL',
      'tainted',
      'caustic',
    );
    expect(
      struck(session.getSession(), 'front', { armor: 0 }).breached,
    ).toEqual([]);
  });

  it('is rolled for when it is shot at', () => {
    const { session, attacker, fire } = battle(SEALED, 'toxic', 'poison');
    const laser = attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!;
    // It hits the front, and holes it.
    fire([laser.id], [6, 6, 3, 4, 5, 5]);
    const { target } = session.getSession().currentState.units;
    expect(target.combatState).toMatchObject({
      state: { destroyed: true, destructionCause: 'crew_killed' },
    });
    expectReloads(session.getSession());
  });
});

describe("a hole in a 'Mech", () => {
  it.each<[AirTaint, AirTaintKind, boolean]>([
    ['toxic', 'poison', true],
    ['toxic', 'caustic', true],
    ['tainted', 'caustic', false],
  ])('in %s air, %s: the head opens %s', (taint, kind, opens) => {
    const start = battle(ATLAS, taint, kind).session.getSession();
    const bare = struck(start, 'head', { armor: 0 });
    expect(bare.breached).toEqual(opens ? ['head'] : []);
    expect(bare.causes).toEqual(opens ? ['pilot_death'] : []);
    expect(struck(start, 'head', { die: 4 }).causes).toEqual([]);
    expect(struck(start, 'head', { die: 5 }).causes).toEqual(bare.causes);

    const arm = struck(start, 'left_arm', { armor: 0 });
    expect(arm.breached).toEqual([]);
  });
});

describe('a hit on a battle armor suit', () => {
  const suit = (squad: string, taint: AirTaint, die: number, armor = 5) => {
    const start = battle(squad, taint, 'poison').session.getSession();
    const from = start.events.length;
    const { after, target, drawn } = struck(start, 'trooper_2', { armor, die });
    return {
      after,
      drawn,
      alive: livingTroopers(target.structure),
      killed: after.events
        .slice(from)
        .filter(({ type }) => type === GameEventType.TrooperKilled)
        .map(({ payload }) => payload),
      breach: after.events
        .slice(from)
        .find(({ type }) => type === GameEventType.LocationBreached)?.payload,
    };
  };

  it('lets toxic air kill the trooper on a 9, whatever armor is left', () => {
    const hit = suit(CAVALIER, 'toxic', 5);
    expect(hit.alive).toBe(3);
    expect(hit.breach).toMatchObject({ roll: 10, target: 9 });
    expect(hit.killed).toEqual([
      { unitId: 'target', trooperIndex: 1, survivingTroopers: 3 },
    ]);
    expect(suit(CAVALIER, 'toxic', 5, 0).alive).toBe(3);

    const held = suit(CAVALIER, 'toxic', 4);
    expect([held.alive, held.drawn, held.breach]).toEqual([4, 2, undefined]);
    const tainted = suit(CAVALIER, 'tainted', 6);
    expect([tainted.alive, tainted.drawn]).toEqual([4, 0]);
  });

  it('needs a 10 where Clan suits close their own holes', () => {
    const hit = suit(ELEMENTAL, 'toxic', 5);
    expect(hit.breach).toMatchObject({ roll: 10, target: 10 });
  });

  it('can cost the squad its last trooper', () => {
    let session = battle(CAVALIER, 'toxic', 'poison').session.getSession();
    for (const trooper of [1, 2, 3, 4])
      session = struck(session, `trooper_${trooper}`, { die: 6 }).after;
    expect(session.currentState.units.target.destroyed).toBe(true);
  });
});

describe('a wound taken in the cockpit', () => {
  /** The pilot's wounds after a first one from `source`, and the dice drawn. */
  const wounded = (
    unit: string,
    taint: AirTaint,
    kind: AirTaintKind,
    { source = 'head_hit', wounds = 1, die = 6, rules }: IWound = {},
  ) => {
    const session = battle(unit, taint, kind, rules).session.getSession();
    const from = session.events.length;
    const { turn, phase } = session.currentState;
    const hit = appendEvent(
      session,
      createPilotHitEvent({
        gameId: session.id,
        sequence: from,
        turn,
        phase,
        unitId: 'target',
        wounds,
        totalWounds: wounds,
        source,
        consciousnessCheckRequired: false,
      }),
    );
    let drawn = 0;
    const after = withHullBreaches(hit, from, () => {
      drawn++;
      return die;
    });
    // Where an aircraft flies is set by hand, so its log does not say it.
    if (unit !== FIGHTER) expectReloads(after);
    const { target } = after.currentState.units;
    return {
      drawn,
      wounds: target.pilotWounds,
      conscious: target.pilotConscious,
      destroyed: target.destroyed ?? false,
      sources: after.events
        .slice(from + 1)
        .filter(({ type }) => type === GameEventType.PilotHit)
        .map(({ payload }) => (payload as IPilotHitPayload).source),
    };
  };

  it('is one more in caustic air', () => {
    for (const taint of ['tainted', 'toxic'] as const) {
      const hit = wounded(ATLAS, taint, 'caustic');
      expect(hit.wounds).toBe(2);
      expect(hit.sources).toEqual(['caustic_air']);
      expect(hit.conscious).toBe(true);
      expect(hit.drawn).toBe(2);
      expect(wounded(ATLAS, taint, 'caustic', { die: 1 }).conscious).toBe(
        false,
      );
      expect(wounded(ATLAS, taint, 'poison').wounds).toBe(1);
    }
  });

  it('is not rolled for at once under the Core rule for wounded pilots', () => {
    const rules = [CORE_CONSCIOUSNESS];
    const hit = wounded(ATLAS, 'tainted', 'caustic', { die: 1, rules });
    expect(hit).toMatchObject({ wounds: 2, conscious: true, drawn: 0 });
  });

  it('counts for a crew critical of an aircraft, and not for a fall', () => {
    const fighter = (source: IPilotHitPayload['source']) =>
      wounded(FIGHTER, 'tainted', 'caustic', { source }).wounds;
    expect(fighter('crew_critical')).toBe(2);
    expect(fighter('ammo_explosion')).toBe(1);
    expect(
      wounded(ATLAS, 'tainted', 'caustic', { source: 'fall' }).wounds,
    ).toBe(1);
  });

  it('can be the last one, and does nothing to the dead', () => {
    const last = wounded(ATLAS, 'tainted', 'caustic', { wounds: 5 });
    expect([last.wounds, last.destroyed]).toEqual([6, true]);
    expect(wounded(ATLAS, 'tainted', 'caustic', { wounds: 6 }).sources).toEqual(
      [],
    );
  });
});

it('a battle begun before holes let the air in goes on as it was', () => {
  const { id, events } = battle(SEALED, 'toxic', 'poison').session.getSession();
  const { badAirGetsIn, ...opening } = events[0]!
    .payload as IGameCreatedPayload;
  expect(badAirGetsIn).toBe(true);
  const old = [{ ...events[0]!, payload: opening }, ...events.slice(1)];
  const session = hydrateGameSessionFromEvents(id, old);
  expect(struck(session, 'front', { armor: 0 }).breached).toEqual([]);
});
