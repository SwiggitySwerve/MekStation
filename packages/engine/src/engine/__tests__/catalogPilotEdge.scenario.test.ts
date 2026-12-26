/** A pilot's Edge in a player's battle: each owned trigger is one point, and a
 * point rolls one bad result again (MegaMek 48fcb2f64a1b Mek.java:2741-2776,
 * RulesPilot.java:96-125, TWGameManager.java:23522-23536). */
import type {
  IAttackResolvedPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IPilotHitPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { createHeatGeneratedEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  projectAssignedPilotAbilities,
  projectSkirmishPilotAbilities,
} from '@/utils/gameplay/pilotAbilityProjection';

import {
  catalogBattle,
  catalogUnitFiles,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Left torso: 14 armor, a heat sink and AC/5 ammunition. */
const HERMES = 'battlemechs/3-succession-wars/standard/Hermes II HER-2S';

const owning = (...ids: string[]) =>
  projectAssignedPilotAbilities({
    abilities: ids.map((abilityId) => ({
      abilityId,
      acquiredDate: '3050-01-01',
    })),
  });

/** 2d6 as the battle draws them: the hit, then a place on the front table. */
const HIT = [6, 6];
const HEAD = [6, 6];
const THROUGH_ARMOR = [1, 1];
const CENTER_TORSO = [4, 3];
const LEFT_TORSO = [4, 4];
/** A die of a damage, critical or consciousness roll takes a pair. */
const die = (...values: number[]) => values.flatMap((value) => [value, 3]);

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);
const shots = (events: readonly IGameEvent[]) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved);
const wounds = (events: readonly IGameEvent[]) =>
  payloads<IPilotHitPayload>(events, GameEventType.PilotHit);
const damaged = (events: readonly IGameEvent[]) =>
  payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied);

const unitOf = (battle: ICatalogBattle, id: string) =>
  battle.session.getSession().currentState.units[id];

function laser(battle: ICatalogBattle): string {
  return battle.attacker.weapons.find((w) => w.name === 'Medium Laser')!.id;
}

/** The battle state rebuilt from its events is the one the battle holds. */
function expectReplaysTheSame(battle: ICatalogBattle): void {
  const { id, events, currentState } = battle.session.getSession();
  expect(hydrateGameSessionFromEvents(id, events).currentState.units).toEqual(
    currentState.units,
  );
}

describe('the Edge points a new battle gives a pilot', () => {
  it('counts one for each owned trigger that works, on every projection', () => {
    const abilities = [
      'edge_when_headhit',
      'edge_when_tac',
      'edge_when_ko',
      'edge_when_explosion',
      'edge_when_masc_fails',
      'edge_when_aero_ko',
      'edge_when_aero_alt_loss',
      'edge_when_aero_lucky_crit',
      'edge_when_aero_explosion',
      'edge_when_aero_nuke_crit',
      'sniper',
    ];
    expect(owning(...abilities).edgePointsRemaining).toBe(9);
    expect(
      projectSkirmishPilotAbilities({ abilities }).edgePointsRemaining,
    ).toBe(9);
    expect(owning('sniper')).not.toHaveProperty('edgePointsRemaining');
  });
});

describe('Edge against weapon fire', () => {
  it('rolls a head hit again, once', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
      targetPilot: owning('edge_when_headhit'),
    });
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(1);

    const first = battle.fire(
      [laser(battle)],
      [...HIT, ...HEAD, ...CENTER_TORSO],
    );
    expect(shots(first.events)[0]).toMatchObject({
      location: 'center_torso',
      edgeTrigger: 'edge_when_headhit',
      edgeSupersededLocation: 'head',
      edgePointsRemaining: 0,
    });
    expect(damaged(first.events).map((d) => d.location)).toEqual([
      'center_torso',
    ]);
    expect(wounds(first.events)).toEqual([]);
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);

    battle.nextWeaponPhase();
    const second = battle.fire([laser(battle)], [...HIT, ...HEAD]);
    expect(shots(second.events)[0].location).toBe('head');
    expect(shots(second.events)[0]).not.toHaveProperty('edgePointsRemaining');
    expectReplaysTheSame(battle);
  });

  it('rolls a through-armor hit again', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
      targetPilot: owning('edge_when_tac'),
    });
    const { events } = battle.fire(
      [laser(battle)],
      [...HIT, ...THROUGH_ARMOR, ...LEFT_TORSO],
    );
    expect(shots(events)[0]).toMatchObject({
      location: 'left_torso',
      edgeTrigger: 'edge_when_tac',
      edgePointsRemaining: 0,
    });
    expect(payloads(events, GameEventType.CriticalHit)).toEqual([]);
    expectReplaysTheSame(battle);
  });

  it('rolls a knock-out again', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
      targetPilot: owning('edge_when_ko'),
    });
    const { events } = battle.fire(
      [laser(battle)],
      [...HIT, ...HEAD, ...die(1, 1, 6, 6)],
    );
    expect(wounds(events)[0]).toMatchObject({
      consciousnessCheckPassed: true,
      edgeTrigger: 'edge_when_ko',
      edgePointsRemaining: 0,
    });
    expect(unitOf(battle, 'target').pilotConscious).toBe(true);
    expectReplaysTheSame(battle);
  });

  /** Twenty points into the left torso, then one critical hit there. */
  function ac20IntoAmmo(abilities: string[], dice: readonly number[]) {
    const battle = catalogBattle(ATLAS, 3, HERMES, [], {
      targetPilot: owning(...abilities),
    });
    const ac20 = battle.attacker.weapons.find((w) => /AC\/20/.test(w.name))!;
    const { events } = battle.fire(
      [ac20.id],
      [...HIT, ...LEFT_TORSO, ...die(4, 4), ...dice],
    );
    return { battle, events };
  }
  const criticals = (events: readonly IGameEvent[]) =>
    payloads<ICriticalHitResolvedPayload>(
      events,
      GameEventType.CriticalHitResolved,
    );
  /** The slot dice of the ammunition and of the heat sink. */
  const AMMO = die(1, 2);
  const HEAT_SINK = die(1, 1);

  it('rolls a critical on ammunition again', () => {
    const { battle, events } = ac20IntoAmmo(
      ['edge_when_explosion'],
      [...AMMO, ...HEAT_SINK],
    );
    expect(criticals(events)).toMatchObject([
      { componentType: 'heat_sink', edgePointsRemaining: 0 },
    ]);
    expect(payloads(events, GameEventType.AmmoExplosion)).toEqual([]);
    expectReplaysTheSame(battle);
  });

  it('keeps an ammunition hit the new roll finds again, and Edge then rerolls the blackout', () => {
    const { battle, events } = ac20IntoAmmo(
      ['edge_when_explosion', 'edge_when_ko'],
      [...AMMO, ...AMMO, ...die(1, 1, 6, 6)],
    );
    expect(criticals(events)[0]).toMatchObject({
      componentType: 'ammo',
      edgePointsRemaining: 1,
    });
    expect(payloads(events, GameEventType.AmmoExplosion)).toHaveLength(1);
    expect(
      wounds(events).find((w) => w.source === 'ammo_explosion'),
    ).toMatchObject({ edgeTrigger: 'edge_when_ko', edgePointsRemaining: 0 });
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);
    expectReplaysTheSame(battle);
  });

  it('does not give a second point back when the knock-out and the ammunition are one hit', () => {
    // A head hit's knock-out reroll is recorded after the shot's criticals.
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
      targetPilot: owning('edge_when_ko', 'edge_when_headhit'),
    });
    const head = () =>
      battle.fire(
        [laser(battle)],
        [...HIT, ...HEAD, ...HEAD, ...die(1, 1, 6, 6)],
      );
    const { events } = head();
    expect(shots(events)[0]).toMatchObject({ edgePointsRemaining: 1 });
    expect(wounds(events)[0]).toMatchObject({ edgePointsRemaining: 0 });
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);
    expectReplaysTheSame(battle);
  });
});

/** To the physical phase, one hex apart. */
function closeQuarters(targetPilot: ReturnType<typeof owning>) {
  const battle = catalogBattle(ATLAS, 1, ATLAS, [], { targetPilot });
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  // The other side may hold the first activation; it passes.
  session.completePhysicalAttack('target');
  return battle;
}

function strike(
  battle: ICatalogBattle,
  attack: 'punch' | 'kick',
  dice: readonly number[],
) {
  const from = battle.session.getSession().events.length;
  battle.session.applyPhysicalAttack(
    'attacker',
    'target',
    attack,
    attack === 'kick' ? 'rightLeg' : 'rightArm',
  );
  battle.load(dice);
  battle.session.advancePhase();
  return battle.session.getSession().events.slice(from);
}

describe('Edge for a fighter pilot', () => {
  it('rolls a knock-out from heat again', () => {
    // Without ammunition: at this heat it would explode and wound first.
    const fighter = catalogUnitFiles('aerospace').find((path) =>
      path.endsWith('/Bashkir C'),
    )!;
    const battle = catalogBattle(fighter, 10, ATLAS, ['maxtech_heat_scale'], {
      attackerPilot: owning('edge_when_aero_ko'),
    });
    recordEvent(battle.session, (game, sequence) =>
      createHeatGeneratedEvent(
        game.id,
        sequence,
        game.currentState.turn,
        GamePhase.WeaponAttack,
        'attacker',
        90,
        'external',
        90,
      ),
    );
    const from = battle.session.getSession().events.length;
    // Every die a 1: the heat wound's knock-out roll fails, twice.
    battle.load(Array(40).fill(1));
    battle.session.advancePhase();
    battle.session.advancePhase();
    battle.session.advancePhase();
    const events = battle.session.getSession().events.slice(from);
    expect(wounds(events)).toMatchObject([
      {
        unitId: 'attacker',
        source: 'heat',
        edgeTrigger: 'edge_when_aero_ko',
        edgePointsRemaining: 0,
      },
    ]);
    expect(unitOf(battle, 'attacker').edgePointsRemaining).toBe(0);
    // The battle sets the place of an aircraft by hand; the pilot is replayed.
    const { id, events: all } = battle.session.getSession();
    const { pilotWounds, pilotConscious } = unitOf(battle, 'attacker');
    expect(
      hydrateGameSessionFromEvents(id, all).currentState.units.attacker,
    ).toMatchObject({ edgePointsRemaining: 0, pilotWounds, pilotConscious });
  });
});

describe('two Edge rolls in one head hit', () => {
  it('takes one point for each', () => {
    // Ryoken Attwater carries LB 5-X ammunition in its head.
    const battle = catalogBattle(
      'battlemechs/1-age-of-war/standard/Warhammer WHM-6R',
      3,
      'battlemechs/4-clan-invasion/advanced/Ryoken Attwater',
      [],
      { targetPilot: owning('edge_when_ko', 'edge_when_explosion') },
    );
    const ppc = battle.attacker.weapons.find((w) => w.name === 'PPC')!.id;
    // Knocked out, rolled again; one critical on the ammunition, rolled again.
    const { events } = battle.fire(
      [ppc],
      [...HIT, ...HEAD, ...die(1, 1, 6, 6), ...die(4, 4, 1, 4, 1, 2)],
    );
    expect(wounds(events)).toMatchObject([
      { edgeTrigger: 'edge_when_ko', edgeSuperseded: true },
    ]);
    expect(unitOf(battle, 'target').pilotConscious).toBe(true);
    expect(
      payloads<ICriticalHitResolvedPayload>(
        events,
        GameEventType.CriticalHitResolved,
      ),
    ).toMatchObject([{ location: 'head', edgePointsRemaining: 0 }]);
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);
    expectReplaysTheSame(battle);
  });
});

describe('Edge in melee', () => {
  it('rolls a punch to the head again', () => {
    const battle = closeQuarters(owning('edge_when_headhit'));
    // Attack 12; punch die 6 is the head, then 3 the left torso.
    const events = strike(battle, 'punch', die(6, 6, 6, 3));
    expect(damaged(events)[0]).toMatchObject({
      unitId: 'target',
      edgeTrigger: 'edge_when_headhit',
      edgeSupersededLocation: 'head',
      edgePointsRemaining: 0,
    });
    expect(damaged(events)[0].location).not.toBe('head');
    expect(
      payloads(events, GameEventType.PhysicalAttackResolved)[0],
    ).toMatchObject({ location: damaged(events)[0].location });
    expect(wounds(events)).toEqual([]);
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);
    expectReplaysTheSame(battle);
  });

  it('rolls a head hit in the fall from a kick again', () => {
    const battle = closeQuarters(owning('edge_when_headhit'));
    // Kick 12 to the right leg; the piloting roll fails; the fall is on the
    // front, its first group to the head, rolled again to the center torso.
    const from = battle.session.getSession().events.length;
    strike(battle, 'kick', [
      ...die(6, 6, 1),
      ...die(1, 1),
      ...die(1),
      ...die(6, 6, 4, 3),
    ]);
    // The piloting roll the kick owes is made in the end phase.
    battle.session.advancePhase();
    battle.session.advancePhase();
    const events = battle.session.getSession().events.slice(from);
    expect(payloads(events, GameEventType.UnitFell)).toMatchObject([
      {
        unitId: 'target',
        edgePointsRemaining: 0,
        edgeRerolls: [
          {
            edgeTrigger: 'edge_when_headhit',
            edgeSupersededLocation: 'head',
          },
        ],
      },
    ]);
    expect(damaged(events).map((d) => d.location)).not.toContain('head');
    expect(unitOf(battle, 'target').edgePointsRemaining).toBe(0);
    expectReplaysTheSame(battle);
  });
});
