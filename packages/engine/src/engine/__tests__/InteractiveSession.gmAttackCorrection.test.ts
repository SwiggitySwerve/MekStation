/**
 * A game master rules that an attack of this turn did something else. The
 * target gets the armor and structure it would have; the attack stays in the
 * log as it was rolled, and a replay keeps the ruling.
 */
import type {
  IGameEvent,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  correctableAttacks,
  gmAttackCorrection,
  type IGmAttackRuling,
} from '@/utils/gameplay/gmAttackCorrection';
import { getGmCorrectionRefusal } from '@/utils/gameplay/gmCorrectionRules';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import type { InteractiveSession } from '../InteractiveSession';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';
import { duel, strike } from './meleeBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = "vehicles/Manticore Heavy Tank 'The Ballista'";
const AC20 = 'atlas-as7-d-ac-20-1';
const LASER = 'atlas-as7-d-medium-laser-1';
const LRM = 'atlas-as7-d-lrm-20-1';

/** Attack 4+4, then where it lands (5+5: left arm, 4+3: center torso). */
const LEFT_ARM = [4, 4, 5, 5];
const CENTER_TORSO = [4, 4, 4, 3];

const target = (session: InteractiveSession): IUnitGameState =>
  session.getState().units.target;

function at(session: InteractiveSession, location: string) {
  const held = heldDamageValues(target(session))!;
  return [
    held.armor[location],
    held.structure[structureLocationOf(location)],
  ] as const;
}

const attacks = (session: InteractiveSession) =>
  correctableAttacks(session.getSession());

function worked(
  session: InteractiveSession,
  ruling: IGmAttackRuling,
): Extract<IGmCorrectionAppliedPayload, { family: 'attack' }> {
  const result = gmAttackCorrection(session.getSession(), ruling);
  if ('refusal' in result) throw new Error(result.refusal);
  return result.correction;
}

function rule(session: InteractiveSession, ruling: IGmAttackRuling): void {
  session.applyGmCorrection(worked(session, ruling));
}

function refusal(
  session: InteractiveSession,
  ruling: IGmAttackRuling,
): string | undefined {
  const result = gmAttackCorrection(session.getSession(), ruling);
  return 'refusal' in result ? result.refusal : undefined;
}

function record(
  session: InteractiveSession,
  type: GameEventType,
  payload: object,
): void {
  recordEvent(
    session,
    ({ id, currentState: { turn, phase } }, sequence) =>
      ({
        id: `event-${sequence}`,
        gameId: id,
        timestamp: '2026-12-25T00:00:00.000Z',
        sequence,
        turn,
        phase,
        type,
        payload,
      }) as IGameEvent,
  );
}

/** The live state, a replay of the log and its stored form must all agree. */
function expectKept(session: InteractiveSession): void {
  const { id, events, currentState } = session.getSession();
  const stored = JSON.parse(JSON.stringify(events)) as typeof events;
  expect(deriveState(id, stored).units).toEqual(currentState.units);
  expect(hydrateGameSessionFromEvents(id, stored).currentState.units).toEqual(
    currentState.units,
  );
}

describe('GM correction of an attack', () => {
  it('takes back a hit, keeps the roll in the log, and can rule it a hit again', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const whole = at(session, 'left_arm');
    battle.fire([AC20], LEFT_ARM);
    const [shot] = attacks(session);
    expect(shot).toMatchObject({
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: AC20,
      hit: true,
      location: 'left_arm',
      damage: 20,
    });
    expect(at(session, 'left_arm')).toEqual([whole[0] - 20, whole[1]]);
    const rolled = session.getSession().events.slice();

    rule(session, { attackSequence: shot.attackSequence, hit: false });
    expect(at(session, 'left_arm')).toEqual(whole);
    expect(session.getSession().events.slice(0, rolled.length)).toEqual(rolled);
    expect(attacks(session)[0]).toMatchObject({ hit: false });
    expect(
      refusal(session, { attackSequence: shot.attackSequence, hit: false }),
    ).toMatch(/how it stands/);

    rule(session, {
      attackSequence: shot.attackSequence,
      hit: true,
      location: 'right_leg',
      damage: 7,
    });
    expect(at(session, 'left_arm')).toEqual(whole);
    const leg = at(session, 'right_leg');
    rule(session, { attackSequence: shot.attackSequence, hit: false });
    expect(at(session, 'right_leg')).toEqual([leg[0] + 7, leg[1]]);
    expectKept(session);
  });

  it('takes back an attack on armor that is no longer a whole number', () => {
    const { session } = catalogBattle(ATLAS, 3);
    const [armor] = at(session, 'left_arm');
    // Two bursts of a support laser, which does a fraction of a point.
    const left = [armor - 0.61, armor - 0.61 - 0.84];
    for (const [index, armorRemaining] of left.entries())
      for (const [type, payload] of [
        [
          GameEventType.AttackResolved,
          {
            attackerId: 'attacker',
            targetId: 'target',
            weaponId: `support-laser-${index}`,
            roll: 8,
            toHitNumber: 7,
            hit: true,
            location: 'left_arm',
            damage: index ? 0.84 : 0.61,
          },
        ],
        [
          GameEventType.DamageApplied,
          {
            unitId: 'target',
            location: 'left_arm',
            damage: index ? 0.84 : 0.61,
            armorRemaining,
            structureRemaining: at(session, 'left_arm')[1],
            locationDestroyed: false,
          },
        ],
      ] as const)
        record(session, type, payload);
    const [first] = attacks(session);
    const ruling = { attackSequence: first.attackSequence, hit: false };
    const correction = worked(session, ruling);
    expect(gmCorrectionSchema.parse(correction)).toEqual(correction);
    rule(session, ruling);
    expect(at(session, 'left_arm')[0]).toBeCloseTo(armor - 0.84);
    expectKept(session);
    // A value typed by hand is still a whole number.
    expect(
      session.getGmCorrectionRefusal({
        family: 'damage',
        unitId: 'target',
        location: 'left_arm',
        armor: 3.5,
        structure: at(session, 'left_arm')[1],
      }),
    ).toMatch(/^Armor must be a whole number/);
  });

  it("counts what a reinforced 'Mech lost, not what was rolled", () => {
    const { session } = catalogBattle(ATLAS, 3);
    const [armor, structure] = at(session, 'left_arm');
    // 10 points past the armor take half as many of the structure.
    record(session, GameEventType.AttackResolved, {
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: 'laser',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'left_arm',
      damage: armor + 10,
    });
    record(session, GameEventType.DamageApplied, {
      unitId: 'target',
      location: 'left_arm',
      damage: armor + 5,
      armorRemaining: 0,
      structureRemaining: structure - 5,
      locationDestroyed: false,
    });
    const [shot] = attacks(session);
    const { attackSequence, location, damage } = shot;
    expect(damage).toBe(armor + 5);
    // Unchanged, it changes nothing.
    expect(
      refusal(session, { attackSequence, hit: true, location, damage }),
    ).toMatch(/how it stands/);
    rule(session, { attackSequence, hit: true, location, damage: armor + 2 });
    expect(at(session, 'left_arm')).toEqual([0, structure - 2]);
    rule(session, { attackSequence, hit: false });
    expect(at(session, 'left_arm')).toEqual([armor, structure]);
    expectKept(session);
  });

  it('makes a miss hit, through the armor and into the structure', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    battle.fire([LASER], [1, 1]);
    const [shot] = attacks(session);
    expect(shot.hit).toBe(false);
    const [armor, structure] = at(session, 'left_arm');
    rule(session, {
      attackSequence: shot.attackSequence,
      hit: true,
      location: 'left_arm',
      damage: armor + 3,
    });
    expect(at(session, 'left_arm')).toEqual([0, structure - 3]);
    expectKept(session);
  });

  it('takes back every group of a cluster', () => {
    const battle = catalogBattle(ATLAS, 7);
    const { session } = battle;
    const before = heldDamageValues(target(session))!;
    // Attack, cluster roll, then a location for each group.
    battle.fire([LRM], [6, 6, 5, 5, 5, 5, 4, 3, 4, 4, 5, 4, 3, 3]);
    const [shot] = attacks(session);
    expect(shot).toMatchObject({ hit: true, groups: expect.any(Array) });
    const hurt = heldDamageValues(target(session))!;
    expect(
      Object.keys(before.armor).filter(
        (location) => hurt.armor[location] !== before.armor[location],
      ).length,
    ).toBeGreaterThan(1);
    rule(session, { attackSequence: shot.attackSequence, hit: false });
    expect(heldDamageValues(target(session))!.armor).toEqual(before.armor);
  });

  it('corrects one location of a cluster and leaves the others', () => {
    const battle = catalogBattle(ATLAS, 7);
    const { session } = battle;
    battle.fire([LRM], [6, 6, 5, 5, 5, 5, 4, 3, 4, 4, 5, 4, 3, 3]);
    const [{ attackSequence, groups = [], damage, location }] =
      attacks(session);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.reduce((sum, group) => sum + group.damage, 0)).toBe(damage);
    // Unchanged, it changes nothing.
    const hit = { attackSequence, hit: true, location } as const;
    expect(refusal(session, { ...hit, groups })).toMatch(/how it stands/);

    const [first, ...others] = groups;
    const hurt = heldDamageValues(target(session))!.armor;
    const moved = [{ location: 'head', damage: 2 }, ...others];
    rule(session, { ...hit, groups: moved });
    expect(heldDamageValues(target(session))!.armor).toEqual({
      ...hurt,
      head: hurt.head - 2,
      [first.location]: hurt[first.location] + first.damage,
    });
    // It stands as ruled, and can be ruled again.
    expect(attacks(session)[0]).toMatchObject({
      location: 'head',
      damage: damage! - first.damage + 2,
      groups: moved,
    });
    expect(refusal(session, { ...hit, groups: moved })).toMatch(
      /how it stands/,
    );
    rule(session, { ...hit, groups });
    expect(heldDamageValues(target(session))!.armor).toEqual(hurt);
    expectKept(session);
  });

  it('names the location that cannot take its share', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    battle.fire([LASER], LEFT_ARM);
    const [{ attackSequence }] = attacks(session);
    const share = (location: string, damage: number) => ({ location, damage });
    for (const [other, reason] of [
      [share('left_arm', 99), /^Left arm: .*can lose \d+ at most/],
      [share('left_arm', 1.5), /^Left arm: Points lost must be a whole/],
      [share('head', 1), /^Head: Name each location once/],
      [share('turret', 1), /^Choose the location/],
      [
        share(
          'center_torso',
          at(session, 'center_torso').reduce((sum, points) => sum + points),
        ),
        /^Center torso: Structure .*only an arm or a leg/,
      ],
    ] as const)
      expect(
        refusal(session, {
          attackSequence,
          hit: true,
          groups: [share('head', 1), other],
        }),
      ).toMatch(reason);
  });

  it('takes the first of two hits back from the inside out', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    const [armor, structure] = at(session, 'left_arm');
    battle.fire([AC20], LEFT_ARM);
    // A second hit goes through what the first left.
    const [first] = attacks(session);
    battle.nextWeaponPhase();
    battle.fire([LASER, AC20], [...LEFT_ARM, ...LEFT_ARM]);
    const [laser] = attacks(session);
    expect(laser.attackSequence).not.toBe(first.attackSequence);
    const [, left] = at(session, 'left_arm');
    expect(left).toBeLessThan(structure);
    const total = armor + structure - 45;
    expect(at(session, 'left_arm').reduce((sum, points) => sum + points)).toBe(
      total,
    );
    rule(session, { attackSequence: laser.attackSequence, hit: false });
    const [plate, inside] = at(session, 'left_arm');
    expect(plate + inside).toBe(total + laser.damage!);
    // As if only the 40 points of the two AC/20 shots had landed.
    expect([plate, inside]).toEqual([
      Math.max(0, armor - 40),
      structure - Math.max(0, 40 - armor),
    ]);
  });

  // The cannon's rest goes on to the torso.
  it.each([
    ['damaged', 10],
    ['destroyed', 0],
  ])(
    'refuses to take back what %s an arm that a later hit went through',
    (_, armor) => {
      const { session, fire } = catalogBattle(ATLAS, 3);
      session.applyGmCorrection({
        family: 'damage',
        unitId: 'target',
        location: 'left_arm',
        armor,
        structure: 5,
      });
      const torso = at(session, 'left_torso');
      fire([LASER, AC20], [...LEFT_ARM, ...LEFT_ARM]);
      expect(at(session, 'left_arm')).toEqual([0, 0]);
      expect(at(session, 'left_torso')).not.toEqual(torso);
      const [laser, cannon] = [5, 20].map(
        (damage) => attacks(session).find((made) => made.damage === damage)!,
      );
      expect(
        refusal(session, {
          attackSequence: laser.attackSequence,
          hit: false,
        }),
      ).toMatch(/A later hit went on through a location this attack hit/);
      // The last hit went on itself, and comes back whole.
      rule(session, { attackSequence: cannon.attackSequence, hit: false });
      expect(at(session, 'left_torso')).toEqual(torso);
      rule(session, { attackSequence: laser.attackSequence, hit: false });
      expect(at(session, 'left_arm')).toEqual([armor, 5]);
    },
  );

  it('corrects an attack on a vehicle where its damage rules read it', () => {
    const battle = catalogBattle(ATLAS, 3, TANK);
    const { session } = battle;
    const before = heldDamageValues(target(session))!;
    battle.fire([LASER], CENTER_TORSO);
    const [shot] = attacks(session);
    expect(shot.hit).toBe(true);
    expect(heldDamageValues(target(session))!.armor).not.toEqual(before.armor);
    rule(session, { attackSequence: shot.attackSequence, hit: false });
    expect(heldDamageValues(target(session))!).toMatchObject({
      armor: before.armor,
      structure: before.structure,
    });
    expectKept(session);
  });

  it('corrects a kick', () => {
    const battle = duel(ATLAS);
    const before = heldDamageValues(target(battle.session))!;
    strike(battle, 'kick', [6, 6], 'rightLeg');
    const kick = attacks(battle.session).at(-1)!;
    expect(kick).toMatchObject({ attackType: 'kick', hit: true });
    const { events } = battle.session.getSession();
    expect(heldDamageValues(target(battle.session))!.armor).not.toEqual(
      before.armor,
    );
    rule(battle.session, { attackSequence: kick.attackSequence, hit: false });
    expect(
      heldDamageValues(target(battle.session))!.armor[kick.location!],
    ).toBe(before.armor[kick.location!]);
    expect(battle.session.getSession().events).toHaveLength(events.length + 1);
  });

  it('refuses what the battle cannot hold, and records nothing', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    battle.fire([AC20], LEFT_ARM);
    const [{ attackSequence }] = attacks(session);
    const hit = { attackSequence, hit: true } as const;
    expect(refusal(session, { ...hit, location: 'turret', damage: 1 })).toMatch(
      /Choose the location/,
    );
    for (const damage of [0, 1.5, -1, Number.NaN])
      expect(refusal(session, { ...hit, location: 'head', damage })).toMatch(
        /whole number/,
      );
    expect(refusal(session, { ...hit, location: 'head', damage: 99 })).toMatch(
      /can lose \d+ at most/,
    );
    const [armor, structure] = at(session, 'center_torso');
    expect(
      refusal(session, {
        ...hit,
        location: 'center_torso',
        damage: armor + structure,
      }),
    ).toMatch(/only an arm or a leg/);
    expect(
      refusal(session, { ...hit, location: 'left_arm', damage: 20 }),
    ).toMatch(/how it stands/);

    // A correction is the battle's own sum, whoever sends it.
    const honest = worked(session, { attackSequence, hit: false });
    const { events } = session.getSession();
    for (const forged of [
      { ...honest, attackerId: 'target' },
      { ...honest, unitId: 'attacker' },
      { ...honest, changes: [{ ...honest.changes[0], armor: 1 }] },
      { ...honest, changes: [...honest.changes, ...honest.changes] },
    ])
      expect(() => session.applyGmCorrection(forged)).toThrow(/moved on/);
    expect(session.getSession().events).toHaveLength(events.length);
    expect(gmCorrectionSchema.parse(honest)).toEqual(honest);

    // The turn is over: too late.
    battle.nextWeaponPhase();
    expect(() => session.applyGmCorrection(honest)).toThrow(
      /attack of this turn/,
    );
  });

  it('takes a lost arm back, and a hit can take one', () => {
    const battle = catalogBattle(ATLAS, 3);
    const { session } = battle;
    battle.fire([LASER], LEFT_ARM);
    const [{ attackSequence }] = attacks(session);
    const [armor, structure] = at(session, 'right_arm');
    rule(session, {
      attackSequence,
      hit: true,
      location: 'right_arm',
      damage: armor + structure,
    });
    expect(target(session).destroyedLocations).toEqual(['right_arm']);
    rule(session, { attackSequence, hit: false });
    expect(target(session).destroyedLocations).toEqual([]);
    expect(at(session, 'right_arm')).toEqual([armor, structure]);
  });
});
