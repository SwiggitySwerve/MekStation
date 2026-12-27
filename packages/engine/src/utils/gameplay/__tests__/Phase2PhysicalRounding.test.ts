/**
 * Phase 2.1 independent examples: charge and Death from Above damage rounding.
 *
 * Reference: MegaMek goalPin 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (config/reference-policy/derivation.json goalPins.megamek), read via git show:
 * - TWRulesPhysical.java:257-266  charge = ceil(weight / 10.0 * (hexesMoved - 1)),
 *   hexesMoved 0 treated as 1; rounding happens once, after the multiply.
 * - TWRulesPhysical.java:288-292  damage to charger = ceil(targetWeight / 10.0).
 * - DfaAttackAction.java:85-87    damage to DFA attacker = ceil(weight / 5.0), total.
 * - DfaAttackAction.java:92-97    DFA = ceil(weight / 10.0 * 3.0); talons (int)(x * 1.5).
 * - TWGameManager.java:17199-17205 attacker damage applied in 5-point clusters, each
 *   cluster rolled on the kick table (rollHitLocation HIT_KICK, SIDE_FRONT).
 * - Mek.java:2974-3003  front kick table: d6 1-3 right leg, 4-6 left leg.
 * - Neither TWRulesPhysical.getChargeDamage nor DfaAttackAction.getDamageFor reads
 *   TSM (they use entity.getWeight()); KickAttackAction.java:122 does apply it to kicks.
 * - QuadMek.java:570-572  quad front kick table: d6 1-3 left front leg (left_arm),
 *   4-6 right front leg (right_arm).
 * - TWGameManager.java:17128-17130 (DFA) and 16217-16247 (charge): every target
 *   cluster rolls its own location.
 * Edition/page for Total Warfare was not verified here; the Java pin is the citation.
 *
 * Expected values are hand-worked from those formulas, not computed by the app.
 * Applied-damage cases drive the live session and runner appliers with scripted
 * dice and sum the DamageApplied events per location.
 */
import type { IComponentDamageState, IGameEvent } from '@/types/gameplay';

import { FiringArc, GameEventType } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  PhysicalAttackType,
} from '../physicalAttacks/types';

import {
  calculateChargeDamageToAttacker,
  calculateChargeDamageToTarget,
} from '../physicalAttacks';
import {
  calculateDFADamageToAttacker,
  calculateDFADamageToTarget,
  calculatePhysicalDamage,
  splitPhysicalDamageIntoClusters,
} from '../physicalAttacks/damage';
import {
  resolvePhysicalAttack,
  determineDfaAttackerLegLocation,
} from '../physicalAttacks/resolution';
import {
  runnerWeakLegsEffects,
  sessionWeakLegsEffects,
  weakLegsCase,
} from './quirkModifiers.weakLegs.fixtures';

const NO_DAMAGE: IComponentDamageState = {
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
};

function input(
  attackType: PhysicalAttackType,
  attackerTonnage: number,
  extra: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput {
  return {
    attackerTonnage,
    pilotingSkill: 5,
    componentDamage: NO_DAMAGE,
    attackType,
    ...extra,
  };
}

/**
 * A DFA hit carrying the damage-owner figures for one side only, so the dice
 * scripted for that side are the only dice consumed. Both units have 30 armor
 * per leg/arm, so no cluster reaches structure or transfers.
 */
function dfaHitCase(
  tonnage: number,
  options: {
    readonly isQuad?: boolean;
    readonly side?: 'attacker' | 'target';
  } = {},
) {
  const c = weakLegsCase({
    attackType: 'dfa',
    quirks: [],
    isQuad: options.isQuad,
  });
  const dfa = input('dfa', tonnage);
  const damage = calculatePhysicalDamage(dfa);
  const targetSide = options.side === 'target';
  return {
    ...c,
    input: dfa,
    result: {
      ...c.result,
      hitLocation: 'center_torso' as const,
      targetDamage: targetSide ? damage.targetDamage : 0,
      attackerDamage: targetSide ? 0 : damage.attackerDamage,
    },
  };
}

type DfaHitCase = ReturnType<typeof dfaHitCase>;
type Applier = (
  c: DfaHitCase,
  faces: readonly number[],
  unitId?: 'attacker' | 'target',
) => Record<string, number>;

function scriptedD6(faces: readonly number[]) {
  let used = 0;
  const roll = () => {
    if (used >= faces.length) {
      throw new Error(`Scripted d6 exhausted after ${faces.length} rolls`);
    }
    return faces[used++];
  };
  return { roll, used: () => used };
}

function damageByLocation(
  events: readonly IGameEvent[],
  unitId: string,
): Record<string, number> {
  const byLocation: Record<string, number> = {};
  for (const event of events) {
    if (event.type !== GameEventType.DamageApplied) continue;
    const payload = event.payload as {
      unitId: string;
      location: string;
      damage: number;
    };
    if (payload.unitId !== unitId || payload.damage <= 0) continue;
    byLocation[payload.location] =
      (byLocation[payload.location] ?? 0) + payload.damage;
  }
  return byLocation;
}

function withAllDiceUsed(
  faces: readonly number[],
  run: (roll: () => number) => readonly IGameEvent[],
  unitId: string,
): Record<string, number> {
  const dice = scriptedD6(faces);
  const events = run(dice.roll);
  expect(dice.used()).toBe(faces.length);
  return damageByLocation(events, unitId);
}

const APPLIERS: readonly (readonly [string, Applier])[] = [
  [
    'the interactive session',
    (c, faces, unitId = 'attacker') =>
      withAllDiceUsed(
        faces,
        (roll) =>
          sessionWeakLegsEffects(c, roll).events.slice(c.session.events.length),
        unitId,
      ),
  ],
  [
    'the simulation runner',
    (c, faces, unitId = 'attacker') =>
      withAllDiceUsed(
        faces,
        (roll) => runnerWeakLegsEffects(c, roll).events,
        unitId,
      ),
  ],
];

function sum(byLocation: Record<string, number>): number {
  return Object.values(byLocation).reduce((total, n) => total + n, 0);
}

// [tonnage, hexesMoved, hand-worked MegaMek charge damage]
const CHARGE_CASES: readonly (readonly [number, number, number])[] = [
  [60, 5, 24], // 6.0 x 4 = 24
  [65, 5, 26], // 6.5 x 4 = 26.0 -> 26 (audit example)
  [70, 5, 28], // 7.0 x 4 = 28
  [75, 5, 30], // 7.5 x 4 = 30.0 -> 30 (audit example)
  [65, 4, 20], // 6.5 x 3 = 19.5 -> 20
  [65, 6, 33], // 6.5 x 5 = 32.5 -> 33
  [25, 3, 5], // 2.5 x 2 = 5.0 -> 5
  [35, 2, 4], // 3.5 x 1 = 3.5 -> 4
  [95, 5, 38], // 9.5 x 4 = 38
  [100, 5, 40], // 10 x 4 = 40
  [65, 1, 0], // 6.5 x 0 = 0
  [65, 0, 0], // hexesMoved 0 -> 1 -> 0
  [60, 1, 0], // 6.0 x 0 = 0
  [60, 0, 0], // hexesMoved 0 -> 1 -> 0
];

// [tonnage, hand-worked MegaMek DFA damage]
const DFA_CASES: readonly (readonly [number, number])[] = [
  [60, 18], // 6.0 x 3 = 18
  [65, 20], // 6.5 x 3 = 19.5 -> 20 (audit example)
  [70, 21], // 7.0 x 3 = 21
  [75, 23], // 7.5 x 3 = 22.5 -> 23
  [25, 8], // 2.5 x 3 = 7.5 -> 8
  [55, 17], // 5.5 x 3 = 16.5 -> 17
  [95, 29], // 9.5 x 3 = 28.5 -> 29
  [100, 30],
];

// [tonnage, ceil(tonnage / 5) total attacker damage, 5-point clusters]
const DFA_ATTACKER_CASES: readonly (readonly [number, number, number[]])[] = [
  [60, 12, [5, 5, 2]],
  [65, 13, [5, 5, 3]],
  [75, 15, [5, 5, 5]],
  [55, 11, [5, 5, 1]],
  [25, 5, [5]],
  [100, 20, [5, 5, 5, 5]],
];

describe('Phase 2.1 charge damage to target (TWRulesPhysical.java:257-266)', () => {
  it.each(CHARGE_CASES)(
    '%s t after %s hexes deals %s',
    (tonnage, hexesMoved, expected) => {
      const charge = input('charge', tonnage, { hexesMoved });
      expect(calculateChargeDamageToTarget(charge)).toBe(expected);
      expect(calculatePhysicalDamage(charge).targetDamage).toBe(expected);
    },
  );

  it('does not double charge damage for active TSM (50 t, heat 9, 5 hexes -> 20)', () => {
    const charge = input('charge', 50, {
      hexesMoved: 5,
      heat: 9,
      hasTSM: true,
    });
    expect(calculatePhysicalDamage(charge).targetDamage).toBe(20);
  });
});

describe('Phase 2.1 charge damage to attacker (TWRulesPhysical.java:288-292)', () => {
  it.each([
    [65, 7],
    [75, 8],
    [20, 2],
    [100, 10],
  ])(
    'target of %s t deals %s back to the charger',
    (targetTonnage, expected) => {
      const charge = input('charge', 50, { hexesMoved: 5, targetTonnage });
      expect(calculateChargeDamageToAttacker(charge)).toBe(expected);
      expect(calculatePhysicalDamage(charge).attackerDamage).toBe(expected);
    },
  );

  it('needs no hexes moved to damage an 80 t charger', () => {
    const charge = input('charge', 80, { targetTonnage: 75 });
    expect(calculateChargeDamageToAttacker(charge)).toBe(8);
  });
});

describe('Phase 2.1 DFA damage to target (DfaAttackAction.java:92-97)', () => {
  it.each(DFA_CASES)('%s t deals %s', (tonnage, expected) => {
    const dfa = input('dfa', tonnage);
    expect(calculateDFADamageToTarget(dfa)).toBe(expected);
    expect(calculatePhysicalDamage(dfa).targetDamage).toBe(expected);
  });

  it('applies talons after rounding: 65 t -> (int)(20 * 1.5) = 30', () => {
    const dfa = input('dfa', 65, {
      leftLegHasTalons: true,
      rightLegHasTalons: true,
    });
    expect(calculateDFADamageToTarget(dfa)).toBe(30);
  });

  it('does not double DFA damage for active TSM (50 t, heat 9 -> 15)', () => {
    const dfa = input('dfa', 50, { heat: 9, hasTSM: true });
    expect(calculatePhysicalDamage(dfa).targetDamage).toBe(15);
  });
});

describe('Phase 2.1 DFA damage to attacker (DfaAttackAction.java:85-87, TWGameManager.java:17199-17205)', () => {
  it.each(DFA_ATTACKER_CASES)(
    '%s t takes %s in clusters %j',
    (tonnage, total, clusters) => {
      const dfa = input('dfa', tonnage);
      expect(calculateDFADamageToAttacker(dfa)).toBe(total);
      expect(calculatePhysicalDamage(dfa).attackerDamage).toBe(total);
      expect(splitPhysicalDamageIntoClusters(total)).toEqual(clusters);
    },
  );

  it.each([1, 2, 3, 4, 5, 6])(
    'each cluster follows the front kick table for d6 = %s (Mek.java:2990-3003, QuadMek.java:570-572)',
    (face) => {
      const roller = () => face;
      expect(determineDfaAttackerLegLocation(roller)).toBe(
        face <= 3 ? 'right_leg' : 'left_leg',
      );
      expect(determineDfaAttackerLegLocation(roller, { isQuad: true })).toBe(
        face <= 3 ? 'left_arm' : 'right_arm',
      );
    },
  );

  describe.each(APPLIERS)('%s applies', (_name, apply) => {
    it.each(DFA_ATTACKER_CASES)(
      'the whole %s t return damage (%s) to the biped legs the kick dice pick',
      (tonnage, total, clusters) => {
        // Alternate d6 1 (right leg) and 6 (left leg), one die per cluster.
        const faces = clusters.map((_, i) => (i % 2 === 0 ? 1 : 6));
        const expected: Record<string, number> = {};
        clusters.forEach((cluster, i) => {
          const leg = faces[i] <= 3 ? 'right_leg' : 'left_leg';
          expected[leg] = (expected[leg] ?? 0) + cluster;
        });

        const applied = apply(dfaHitCase(tonnage), faces);
        expect(applied).toEqual(expected);
        expect(sum(applied)).toBe(total);
      },
    );

    it('the 65 t quad return damage to its front legs (QuadMek.java:570-572)', () => {
      // 13 -> clusters 5, 5, 3 on d6 3, 4, 1: left, right, left front leg.
      expect(apply(dfaHitCase(65, { isQuad: true }), [3, 4, 1])).toEqual({
        left_arm: 8,
        right_arm: 5,
      });
    });

    it('a fresh punch-table roll for every DFA target cluster after the first', () => {
      // 65 t: 20 -> clusters 5, 5, 5, 5; the first uses the resolved location,
      // the rest roll d6 1 (left arm), 5 (right arm), 1 (left arm).
      const c = dfaHitCase(65, { side: 'target' });
      expect(apply(c, [1, 5, 1], 'target')).toEqual({
        center_torso: 5,
        left_arm: 10,
        right_arm: 5,
      });
    });
  });
});

describe('Phase 2.1 Melee Specialist does not add to charge or DFA (only ClubAttackAction.java:214, KickAttackAction.java:134, PunchAttackAction.java:425 add it)', () => {
  const pilotAbilities = ['melee_specialist'];

  it('charge: 65 t after 5 hexes still deals 26', () => {
    const charge = input('charge', 65, { hexesMoved: 5, pilotAbilities });
    expect(calculatePhysicalDamage(charge).targetDamage).toBe(26);
  });

  it('DFA: 65 t still deals 20', () => {
    const dfa = input('dfa', 65, { pilotAbilities });
    expect(calculatePhysicalDamage(dfa).targetDamage).toBe(20);
  });

  it('kick keeps the +1 (KickAttackAction.java:110,134): 65 t -> 13 + 1', () => {
    const kick = input('kick', 65, { pilotAbilities });
    expect(calculatePhysicalDamage(kick).targetDamage).toBe(14);
  });
});

// TWRulesPhysical.java:257-266,288-292 and TWGameManager.java:16942-16945, 48fcb2f64.
it('charges with a wet torso round after halving, including return damage', () => {
  const charge = input('charge', 65, {
    hexesMoved: 6,
    targetTonnage: 65,
    attackerWaterDepth: 2,
  });
  expect(calculateChargeDamageToTarget(charge)).toBe(17);
  expect(calculateChargeDamageToAttacker(charge)).toBe(4);
  expect(
    calculateChargeDamageToTarget({
      ...charge,
      attackerWaterDepth: 1,
    }),
  ).toBe(33);
});
it('only a submerged target halves DFA target damage, rounding up', () => {
  const dfa = input('dfa', 75, { targetWaterDepth: 2 });
  expect(calculateDFADamageToTarget(dfa)).toBe(12);
  expect(calculateDFADamageToTarget({ ...dfa, targetWaterDepth: 1 })).toBe(23);
  expect(calculateDFADamageToAttacker(dfa)).toBe(15);
});
// ChargeAttackAction.java:364-381 and DfaAttackAction.java:398-406.
it('selects the full, kick and water cover tables for charges and the full table for prone DFA', () => {
  const charge = input('charge', 65);
  expect(calculatePhysicalDamage(charge).hitTable).toBe('normal');
  expect(
    calculatePhysicalDamage({ ...charge, attackerHeight: 0, targetHeight: 1 })
      .hitTable,
  ).toBe('kick');
  expect(
    calculatePhysicalDamage({ ...charge, targetWaterDepth: 1 }).hitTable,
  ).toBe('punch');
  expect(
    calculatePhysicalDamage(input('dfa', 65, { targetProne: true })).hitTable,
  ).toBe('normal');
});

// ChargeAttackAction.java:362-381, DfaAttackAction.java:398-406 and Mek.java:2816-2915.
it.each([
  ['charge', FiringArc.Left, false, 'BattleMech', 'left_torso'],
  ['charge', FiringArc.Right, false, 'BattleMech', 'right_torso'],
  ['dfa', FiringArc.Left, true, 'BattleMech', 'center_torso_rear'],
  ['dfa', FiringArc.Left, false, 'Vehicle', 'center_torso'],
] as const)(
  'rolls 2d6 for %s from %s against a prone=%s %s',
  (attackType, targetHitArc, targetProne, targetUnitType, location) => {
    const dice = [6, 6, 3, 4];
    const result = resolvePhysicalAttack(
      input(attackType, 65, {
        hexesMoved: 5,
        targetHitArc,
        targetProne,
        targetUnitType,
      }),
      () => dice.shift()!,
    );
    expect(result).toMatchObject({
      hit: true,
      hitLocation: location,
      hitTable: 'normal',
    });
    expect(dice).toEqual([]);
  },
);

it('forecasts charge and DFA with the same terrain depths as resolution', () => {
  const terrainContext = {
    attackerInBuilding: false,
    targetInBuilding: false,
    attackerWaterDepth: 2,
    targetWaterDepth: 1,
  };
  const charge = calculatePhysicalDamage(
    input('charge', 65, { hexesMoved: 6, terrainContext }),
  );
  expect(charge).toMatchObject({ targetDamage: 17, hitTable: 'punch' });
  expect(
    calculatePhysicalDamage(
      input('dfa', 75, {
        terrainContext: { ...terrainContext, targetWaterDepth: 2 },
      }),
    ).targetDamage,
  ).toBe(12);
});
