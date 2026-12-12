/**
 * Phase 2.1 independent examples: missile cluster-roll guidance and modifier
 * combination (audit docs/audits/2026-12-12-mekstation-direction.md, "Where
 * the app and reference differ", missile bullet).
 *
 * Source: MegaMek goalPin 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (config/reference-policy/derivation.json). No rulebook page was verified.
 *
 * Rules profiles at the pin:
 * - Default profile is Core Rules: `rules_system` defaults to RULES_CORE
 *   (BasicGameOptions.java:44-45); Total Warfare is the alternative
 *   (Game.java:349-361).
 * - MRM cluster modifier, Core: -1, or 0 with Apollo
 *   (CoreRulesWeapons.java:122-127, "Core p.186"/"Core p.197"). TW: 0, or -1
 *   with Apollo (TWRulesWeapons.java:113-118). Applied in
 *   MissileWeaponHandler.java:196-200.
 * - Low Profile is a design quirk, active only under the optional quirks rule
 *   (Entity.java:15653-15656), and only on a low-profile glancing blow, i.e.
 *   attack roll == to-hit or to-hit + 1 (WeaponHandler.java:2437-2449); only
 *   then is the cluster roll reduced by 4 (WeaponHandler.java:2345-2346).
 *
 * Guidance eligibility (standard, profile-independent):
 * - LRMHandler.java:248-343 and MissileWeaponHandler.java:145-245 apply the
 *   guidance bonus through one if / else-if chain: Artemis IV (+2), prototype
 *   Artemis IV (+1), Artemis V (+3), [Apollo/MRM], ATM (+2), and only in the
 *   final `else if` Narc (+2). Once linked Artemis guidance is active with
 *   Artemis-capable ammo, Narc is never added, even when ECM or stealth
 *   cancels the Artemis bonus. `isGuidanceActive` (EquipmentActivation.java:
 *   248-256) does not consult ECM. The app's `hasArtemis*` flags are hydrated
 *   only with Artemis-capable ammo (CombatSpecialWeaponSupport.tagArtemis.ts:47).
 *
 * The session and runner both use missileGuidance.ts to build shot context
 * and resolve the modifier. Phase2CombatAttackRoll also exercises the fired bin.
 */
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import {
  lowProfileClusterModifier,
  missileClusterModifier,
} from '@/simulation/runner/phases/weaponAttackClusterModifiers';
import { resolveSpecialProjectileHit } from '@/simulation/runner/phases/weaponAttackFiringModeProjectiles';

import { resolveMissileClusterDamage } from '../gameSessionAttackResolution.ams';
import { calculateClusterModifiers } from '../specialWeaponMechanics';

function lrm10(overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id: 'lrm-10',
    name: 'LRM 10',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 1,
    heat: 4,
    minRange: 6,
    ammoPerTon: 12,
    destroyed: false,
    ...overrides,
  };
}

describe('Phase 2.1 missile guidance eligibility (MegaMek 48fcb2f64 LRMHandler.java:248-343)', () => {
  it('control: Narc alone gives +2 to an LRM against a beaconed target', () => {
    expect(
      calculateClusterModifiers('lrm-10', {}, { narcedTarget: true }).total,
    ).toBe(2);
  });

  it('control: Artemis IV alone gives +2', () => {
    expect(
      calculateClusterModifiers('lrm-10', { hasArtemisIV: true }, {}).total,
    ).toBe(2);
  });

  it('Artemis IV and a Narc beacon do not stack: +2, not +4', () => {
    const result = calculateClusterModifiers(
      'lrm-10',
      { hasArtemisIV: true },
      { narcedTarget: true },
    );

    expect(result.artemisBonus).toBe(2);
    expect(result.narcBonus).toBe(0);
    expect(result.total).toBe(2);
  });

  it('Artemis V and a Narc beacon do not stack: +3, not +5', () => {
    expect(
      calculateClusterModifiers(
        'lrm-10',
        { hasArtemisV: true },
        { narcedTarget: true },
      ).total,
    ).toBe(3);
  });

  it('Artemis IV cancelled by flight-path ECM leaves no Narc fallback: 0', () => {
    const result = calculateClusterModifiers(
      'lrm-10',
      { hasArtemisIV: true },
      { narcedTarget: true, flightPathEcmAffected: true, ecmProtected: false },
    );

    expect(result.artemisBonus).toBe(0);
    expect(result.total).toBe(0);
  });

  it('indirect LRM fire skips the whole guidance chain: Artemis IV and Narc give 0 (LRMHandler.java:248)', () => {
    expect(
      calculateClusterModifiers(
        'lrm-10',
        { hasArtemisIV: true },
        { narcedTarget: true, isIndirectFire: true },
      ).total,
    ).toBe(0);
  });

  it('runner caller: Artemis IV LRM against an own-team Narc target totals +2', () => {
    expect(
      missileClusterModifier({
        weapon: lrm10({ hasArtemisIV: true }),
        context: {
          attackerTeamId: 'player',
          targetNarcedBy: ['player'],
        },
      }),
    ).toBe(2);
  });
});

describe('Phase 2.1 MRM cluster modifier, default Core Rules profile (CoreRulesWeapons.java:122-127)', () => {
  it('an MRM with no Apollo gets -1 under the default Core profile', () => {
    const result = calculateClusterModifiers('mrm-20', {}, {});

    expect(result.mrmPenalty).toBe(-1);
    expect(result.total).toBe(-1);
  });
});

describe('Phase 2.1 Low Profile cluster modifier (WeaponHandler.java:2345-2346,2437-2449)', () => {
  it('the Low Profile quirk alone, without a low-profile glancing blow, does not change the cluster roll', () => {
    expect(
      calculateClusterModifiers('lrm-10', {}, { lowProfile: true }).total,
    ).toBe(0);
  });

  it.each([
    ['roll equals to-hit', 8, 8, -4],
    ['roll is to-hit + 1', 9, 8, -4],
    ['roll is to-hit + 2', 10, 8, 0],
  ])(
    'a low-profile hit where the %s gives %i',
    (_label, attackRoll, toHitNumber, expected) => {
      expect(
        calculateClusterModifiers(
          'lrm-10',
          {},
          { lowProfile: true, attackRoll, toHitNumber },
        ).lowProfilePenalty,
      ).toBe(expected);
    },
  );

  it('a glancing roll band without the quirk does not change the cluster roll', () => {
    expect(
      calculateClusterModifiers(
        'lrm-10',
        {},
        { lowProfile: false, attackRoll: 8, toHitNumber: 8 },
      ).total,
    ).toBe(0);
  });

  it('runner callers: missile and LB-X cluster paths read the same glancing band', () => {
    const glancing = {
      targetLowProfile: true,
      attackRoll: 9,
      toHitNumber: 8,
    } as const;
    const clear = { ...glancing, attackRoll: 10 } as const;

    expect(missileClusterModifier({ weapon: lrm10(), context: glancing })).toBe(
      -4,
    );
    expect(missileClusterModifier({ weapon: lrm10(), context: clear })).toBe(0);
    expect(lowProfileClusterModifier(glancing)).toBe(-4);
    expect(lowProfileClusterModifier(clear)).toBe(0);
    expect(lowProfileClusterModifier({ targetLowProfile: true })).toBe(0);
  });

  it('runner caller: quirk presence alone does not reduce an LRM cluster roll', () => {
    expect(
      missileClusterModifier({
        weapon: lrm10(),
        context: { targetLowProfile: true },
      }),
    ).toBe(0);
  });
});

describe('Phase 2.2 session and runner callers agree on the same fixed cluster roll', () => {
  const lrm10Rack: IWeapon = lrm10({ damage: 10 });
  const sessionDamage = (total: number) =>
    resolveMissileClusterDamage({
      weaponId: 'lrm-10',
      weaponName: 'LRM 10',
      damage: 10,
      diceRoller: () => ({
        dice: [Math.min(6, total - 1), total - Math.min(6, total - 1)],
        total,
        isSnakeEyes: total === 2,
        isBoxcars: total === 12,
      }),
    });
  const runnerDamage = (
    dice: readonly [number, number],
    clusterContext?: Parameters<
      typeof resolveSpecialProjectileHit
    >[0]['clusterContext'],
  ) => {
    const queue = [...dice];
    return resolveSpecialProjectileHit({
      baseWeapon: lrm10Rack,
      shotWeapon: lrm10Rack,
      selectedMode: undefined,
      d6Roller: () => queue.shift() ?? 1,
      clusterContext,
    }).weapon.damage;
  };

  it('an unmodified LRM 10 on cluster roll 8 lands 6 in both callers', () => {
    expect(sessionDamage(8)).toBe(6);
    expect(runnerDamage([4, 4])).toBe(6);
  });

  it('a clear (non-glancing) hit on a Low Profile target matches the session result', () => {
    expect(
      runnerDamage([4, 4], {
        targetLowProfile: true,
        attackRoll: 10,
        toHitNumber: 8,
      }),
    ).toBe(sessionDamage(8));
  });
});
