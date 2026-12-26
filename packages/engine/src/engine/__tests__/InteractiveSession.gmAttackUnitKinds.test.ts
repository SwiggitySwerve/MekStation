/**
 * Corrected attacks on aircraft, platoons, battle armor and ProtoMechs. An
 * attack taken back must leave the unit as a battle in which it missed.
 */
import type { IGameEvent, IGmCorrectionAppliedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  correctableAttacks,
  gmAttackCorrection,
  type IGmAttackRuling,
} from '@/utils/gameplay/gmAttackCorrection';
import { heldDamageValues } from '@/utils/gameplay/gmDamageRules';

import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
  withInfernos,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 10 points a shot, 5 points a shot. */
const PPCS = [AWESOME, 'ppc'] as const;
const LASERS = [ATLAS, 'medium-laser'] as const;
const FIGHTER = 'aerospace/Ahab AHB-443';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PROTO = 'protomechs/Centaur';

const HIT = [6, 5];
const MISS = [1, 1];

const target = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target;

function points(battle: ICatalogBattle) {
  const { armor, structure } = heldDamageValues(target(battle));
  return { armor, structure };
}

const attacks = ({ session }: ICatalogBattle) =>
  correctableAttacks(session.getSession());

/** Fires `weapon` at the target, once for each entry of `dice`. */
function shots(
  file: string,
  dice: readonly (readonly number[])[],
  preset: readonly (readonly [string, number, number])[] = [],
  [attacker, weapon]: readonly [string | CatalogUnitFile, string] = PPCS,
): ICatalogBattle {
  const battle = catalogBattle(attacker, 3, file);
  for (const [location, armor, structure] of preset)
    battle.session.applyGmCorrection({
      family: 'damage',
      unitId: 'target',
      location,
      armor,
      structure,
    });
  const guns = (battle.attacker.weapons ?? [])
    .map(({ id }) => id)
    .filter((id) => id.includes(weapon));
  battle.fire(guns.slice(0, dice.length), dice.flat());
  return battle;
}

function work({ session }: ICatalogBattle, ruling: IGmAttackRuling) {
  return gmAttackCorrection(session.getSession(), ruling);
}

/** Applies the ruling the way it goes over the wire, and replays the log. */
function rule(battle: ICatalogBattle, ruling: IGmAttackRuling): void {
  const worked = work(battle, ruling);
  if ('refusal' in worked) throw new Error(worked.refusal);
  battle.session.applyGmCorrection(
    gmCorrectionSchema.parse(
      JSON.parse(JSON.stringify(worked.correction)),
    ) as IGmCorrectionAppliedPayload,
  );
  // Replayed, the unit holds the same values.
  const { id, events, currentState } = battle.session.getSession();
  const replayed = deriveState(id, events).units.target;
  const { armor, structure, combatState } = currentState.units.target;
  expect(replayed).toMatchObject({ armor, structure });
  if (combatState?.kind !== 'aero')
    expect(replayed.combatState).toEqual(combatState);
}

function refusal(
  battle: ICatalogBattle,
  ruling: IGmAttackRuling,
): string | undefined {
  const worked = work(battle, ruling);
  return 'refusal' in worked ? worked.refusal : undefined;
}

/** Attack, then the nose with the first and third of its eight dice. */
const NOSE = [...HIT, 4, 1, 3, 1, 1, 1, 1, 1];
const THIN_NOSE = [['nose', 13, 9]] as const;

it.each([
  ['an aircraft, through an arc', FIGHTER, [NOSE, NOSE], THIN_NOSE, PPCS],
  ['an aircraft, on armor', FIGHTER, [NOSE, NOSE], [], PPCS],
  ['a platoon', PLATOON, [HIT, HIT], [], PPCS],
  [
    'a squad',
    SQUAD,
    [
      [...HIT, 2, 1],
      [...HIT, 3, 1],
    ],
    [],
    PPCS,
  ],
  [
    'one trooper',
    SQUAD,
    [
      [...HIT, 2, 1],
      [...HIT, 2, 1],
    ],
    [],
    LASERS,
  ],
  [
    'a ProtoMech',
    PROTO,
    [
      [...HIT, 4, 3],
      [...HIT, 4, 3],
    ],
    [],
    LASERS,
  ],
] as const)(
  'leaves %s as if the first of two shots had missed',
  (_name, file, [one, two], preset, gun) => {
    const battle = shots(file, [one, two], preset, gun);
    const missed = shots(file, [MISS, two], preset, gun);
    const [first, second] = attacks(battle);
    expect([first.hit, second.hit]).toEqual([true, true]);
    expect(points(battle)).not.toEqual(points(missed));
    rule(battle, { attackSequence: first.attackSequence, hit: false });
    expect(points(battle)).toEqual(points(missed));
  },
);

describe('an aircraft', () => {
  it('gives back only the structure lost through the arc that was hit', () => {
    const wing = [['leftWing', 4, 9]] as const;
    const battle = shots(FIGHTER, [NOSE], [['nose', 5, 9]]);
    const [{ attackSequence, location, damage }] = attacks(battle);
    expect({ location, damage }).toEqual({ location: 'nose', damage: 8 });
    // 10 rolled: 5 of armor, and half of the rest, rounded, of the structure.
    expect(points(battle)).toMatchObject({
      armor: { nose: 0 },
      structure: { si: 6 },
    });
    // The wing loses structure of its own.
    battle.session.applyGmCorrection({
      family: 'damage',
      unitId: 'target',
      location: wing[0][0],
      armor: 4,
      structure: 2,
    });
    rule(battle, { attackSequence, hit: false });
    expect(points(battle)).toMatchObject({
      armor: { nose: 5, leftWing: 4 },
      structure: { si: 5 },
    });
  });

  it('loses the points of a ruled hit one for one, again and again', () => {
    const battle = shots(FIGHTER, [MISS], [['leftWing', 5, 9]]);
    const [{ attackSequence }] = attacks(battle);
    const before = points(battle);
    const wing = { attackSequence, hit: true, location: 'leftWing' };
    rule(battle, { ...wing, damage: 10 });
    expect(points(battle)).toMatchObject({
      armor: { leftWing: 0 },
      structure: { si: 4 },
    });
    rule(battle, { ...wing, damage: 7 });
    expect(points(battle).structure).toEqual({ si: 7 });
    rule(battle, { ...wing, location: 'aft', damage: 7 });
    rule(battle, { attackSequence, hit: false });
    expect(points(battle)).toEqual(before);
    expect(refusal(battle, { ...wing, damage: 15 })).toMatch(
      /can lose 14 at most/,
    );
    expect(refusal(battle, { ...wing, damage: 14 })).toMatch(
      /does not destroy the unit/,
    );
  });
});

describe('an attack on two arcs of an aircraft', () => {
  it('takes and gives back the structure they share', () => {
    const battle = shots(
      FIGHTER,
      [MISS],
      [
        ['nose', 2, 9],
        ['leftWing', 3, 9],
      ],
    );
    const [{ attackSequence }] = attacks(battle);
    const before = points(battle);
    const groups = [
      { location: 'nose', damage: 4 },
      { location: 'leftWing', damage: 6 },
    ];
    rule(battle, { attackSequence, hit: true, groups });
    expect(points(battle)).toMatchObject({
      armor: { nose: 0, leftWing: 0 },
      structure: { si: 4 },
    });
    expect(refusal(battle, { attackSequence, hit: true, groups })).toMatch(
      /how it stands/,
    );
    rule(battle, { attackSequence, hit: false });
    expect(points(battle)).toEqual(before);
  });
});

describe('a platoon', () => {
  it('loses as many troopers as the ruling says', () => {
    const battle = shots(PLATOON, [HIT]);
    const [{ attackSequence, location, damage }] = attacks(battle);
    expect(location).toBe('platoon');
    const hit = { attackSequence, hit: true, location: 'platoon' };
    const whole = target(battle).structure.platoon + damage!;
    rule(battle, { ...hit, damage: 7 });
    expect(target(battle)).toMatchObject({
      structure: { platoon: whole - 7 },
      combatState: { state: { survivingTroopers: whole - 7 } },
    });
    expect(refusal(battle, { ...hit, damage: 1.5 })).toMatch(/^Troopers lost/);
    expect(refusal(battle, { ...hit, damage: whole })).toMatch(
      /does not destroy the unit/,
    );
  });
});

describe('a squad', () => {
  it('gets the trooper back whom the shot killed, and another falls', () => {
    const battle = shots(SQUAD, [
      [...HIT, 2, 1],
      [...HIT, 2, 1],
    ]);
    expect(target(battle).structure.trooper_2).toBe(0);
    const [first, second] = attacks(battle);
    // Whether he would have lived without the first shot is not recorded.
    expect(
      refusal(battle, { attackSequence: first.attackSequence, hit: false }),
    ).toMatch(/A later hit killed the trooper/);
    const { attackSequence } = second;
    rule(battle, {
      attackSequence,
      hit: true,
      location: 'trooper_4',
      damage: 11,
    });
    expect(target(battle)).toMatchObject({
      armor: { trooper_2: 0, trooper_4: 0 },
      structure: { trooper_2: 1, trooper_4: 0 },
      combatState: { state: { destroyed: false } },
    });
    rule(battle, { attackSequence, hit: false });
    expect(target(battle)).toMatchObject({
      armor: { trooper_4: 10 },
      structure: { trooper_4: 1 },
      destroyedLocations: [],
    });
  });

  it('keeps one trooper alive', () => {
    const battle = shots(SQUAD, [[...HIT, 2, 1]]);
    const [{ attackSequence }] = attacks(battle);
    const groups = [1, 2, 3, 4, 5].map((trooper) => ({
      location: `trooper_${trooper}`,
      damage: 11,
    }));
    expect(refusal(battle, { attackSequence, hit: true, groups })).toMatch(
      /^One trooper must live/,
    );
    rule(battle, { attackSequence, hit: true, groups: groups.slice(1) });
    expect(target(battle).structure).toMatchObject({
      trooper_1: 1,
      trooper_2: 0,
      trooper_5: 0,
    });
  });

  it('gets every trooper back whom infernos burned', () => {
    // Attack, cluster roll, then a trooper for every third missile.
    const battle = shots(
      SQUAD,
      [[...HIT, 6, 6, 2, 5]],
      [],
      [withInfernos(ATLAS), 'srm-6'],
    );
    const [{ attackSequence }] = attacks(battle);
    const burned = Object.values(points(battle).structure);
    expect(burned.filter((alive) => alive === 0).length).toBeGreaterThan(0);
    rule(battle, { attackSequence, hit: false });
    for (const trooper of [1, 2, 3, 4, 5])
      expect(target(battle)).toMatchObject({
        armor: { [`trooper_${trooper}`]: 10 },
        structure: { [`trooper_${trooper}`]: 1 },
      });
  });
});

describe('what stays', () => {
  const event = (
    battle: ICatalogBattle,
    type: GameEventType,
    payload: object,
  ) =>
    recordEvent(
      battle.session,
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

  it('refuses an attack on an aircraft whose gun exploded with it', () => {
    const battle = catalogBattle(ATLAS, 3, FIGHTER);
    event(battle, GameEventType.AttackResolved, {
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: 'gun',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'Nose',
      damage: 5,
    });
    event(battle, GameEventType.CriticalHitResolved, {
      unitId: 'target',
      location: 'nose',
      slotIndex: 0,
      componentType: 'weapon',
      componentName: 'Gauss Rifle',
      effect: 'weapon_destroyed',
      destroyed: true,
      explosionDamage: 2,
    });
    const [{ attackSequence }] = attacks(battle);
    expect(refusal(battle, { attackSequence, hit: false })).toMatch(
      /Something exploded with this attack/,
    );
  });

  it('refuses an attack on an arm that something else took since', () => {
    const battle = shots(ATLAS, [[...HIT, 5, 5]], [], LASERS);
    const [{ attackSequence, location }] = attacks(battle);
    expect(location).toBe('left_arm');
    // How a critical hit that blows the arm off is recorded.
    event(battle, GameEventType.DamageApplied, {
      unitId: 'target',
      location: 'left_arm',
      damage: 0,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    });
    expect(refusal(battle, { attackSequence, hit: false })).toMatch(
      /lost to a critical hit or with its side torso/,
    );
  });
});
