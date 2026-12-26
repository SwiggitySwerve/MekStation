/**
 * The Core house rules about melee: hand weapons at a prone 'Mech on the same
 * level (CoreRulesPhysical.cannotClubProne), -1 for a large target
 * (PhysicalAttackAction.java:214-220) and shields in punches and charges
 * (getShieldDamageBoost, shieldChargeDamage), MegaMek 48fcb2f64.
 */
import type { PhysicalAttackResolutionOptions } from '@/simulation/runner/phases/physicalAttackResolutionTypes';
import type { IDamageAppliedPayload, IGameEvent } from '@/types/gameplay';

import { applyPhysicalDamageEffects } from '@/simulation/runner/phases/physicalAttackDamageEffects';
import { GameEventType } from '@/types/gameplay';
import { shieldOrderId } from '@/types/gameplay/GameSessionStatusEvents';
import {
  CORE_LARGE_IN_MELEE,
  CORE_SHIELD_BLOWS,
  CORE_STRIKE_PRONE,
} from '@/utils/gameplay/coreRules';
import { appendPhysicalAttackDamageEvents } from '@/utils/gameplay/gameSessionPhysicalDamageEvents';

import { duel, strike } from './meleeBattle';
import { hasFallen } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const HATCHETMAN = 'battlemechs/3-succession-wars/standard/Hatchetman HCT-3F';
/** 150 tons. */
const OMEGA = 'battlemechs/5-civil-war/standard/Omega SHP-4X';
/** 75 tons, a medium shield in the right arm. */
const BLACK_KNIGHT =
  'battlemechs/6-dark-age/experimental/Black Knight BLK-NT-2Y';
/** 85 tons, a large shield in the left arm. */
const SASQUATCH = 'battlemechs/4-clan-invasion/standard/Sasquatch SQS-TH-002';
/** 50 tons, a small shield in the left arm. */
const TREBUCHET = 'battlemechs/6-dark-age/standard/Trebuchet TBT-XK7';

it.each([
  ['cannot, under Total Warfare', [], false],
  ['can, under the house rule', [CORE_STRIKE_PRONE], true],
])("a hatchet at a prone 'Mech on the same level %s", (_n, rules, allowed) => {
  const battle = duel(HATCHETMAN, ATLAS, undefined, rules);
  hasFallen(battle.session, 'target');
  expect(strike(battle, 'hatchet').declared !== undefined).toBe(allowed);
});

describe('a kick at a superheavy target', () => {
  const needed = (target: string, rules: readonly string[]) =>
    strike(duel(ATLAS, target, undefined, rules), 'kick', [], 'rightLeg')
      .declared!.toHitNumber;

  it('is 1 easier under the house rule', () => {
    expect(needed(OMEGA, [CORE_LARGE_IN_MELEE])).toBe(needed(OMEGA, []) - 1);
  });

  it('leaves an ordinary target as it was', () => {
    expect(needed(ATLAS, [CORE_LARGE_IN_MELEE])).toBe(needed(ATLAS, []));
  });
});

describe('a shield in melee', () => {
  const punch = (
    file: string,
    limb: 'leftArm' | 'rightArm',
    rules: readonly string[],
  ) =>
    strike(duel(file, ATLAS, undefined, rules), 'punch', [6, 6], limb).resolved!
      .damage;

  it.each([
    ['a small one', TREBUCHET, 'leftArm', 1],
    ['a medium one', BLACK_KNIGHT, 'rightArm', 2],
    ['a large one', SASQUATCH, 'leftArm', 3],
    ['none in this arm', BLACK_KNIGHT, 'leftArm', 0],
  ] as const)('%s adds to the punch', (_name, file, limb, added) => {
    const usual = punch(file, limb, []);
    expect(usual).toBeGreaterThan(0);
    expect(punch(file, limb, [CORE_SHIELD_BLOWS])).toBe(usual! + added);
  });

  /** Where 10 points of its own charge land on the Black Knight. */
  const charged = (rules: readonly string[], raised: boolean) => {
    const { session } = duel(BLACK_KNIGHT, ATLAS, undefined, rules);
    if (raised) {
      session.switchEquipment(
        'attacker',
        true,
        shieldOrderId('right_arm', 'active'),
      );
    }
    const game = session.getSession();
    const { attacker, target } = game.currentState.units;
    const result = {
      toHitNumber: 7,
      roll: 12,
      hit: true,
      targetDamage: 0,
      attackerDamage: 10,
      targetPSR: false,
      attackerPSR: false,
      attackerPSRModifier: 0,
      targetDisplaced: false,
      attackType: 'charge',
    } as const;
    const places = (events: readonly IGameEvent[]) =>
      events
        .filter(({ type }) => type === GameEventType.DamageApplied)
        .map(({ payload }) => (payload as IDamageAppliedPayload).location);
    // A 3 on the punch table is the center torso.
    const played = appendPhysicalAttackDamageEvents({
      session: game,
      turn: 1,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'charge',
        toHitNumber: 7,
      },
      result,
      attackerState: attacker,
      targetState: target,
      d6Roller: () => 3,
    });
    const simulated: IGameEvent[] = [];
    applyPhysicalDamageEffects({
      state: game.currentState,
      events: simulated,
      gameId: game.id,
      unitId: 'attacker',
      unit: attacker,
      target,
      attackType: 'charge',
      attackInput: { attackType: 'charge' },
      result,
      d6Roller: () => 3,
      optionalRules: rules,
    } as unknown as PhysicalAttackResolutionOptions);
    const inBattle = places(played.events.slice(game.events.length));
    expect(places(simulated)).toEqual(inBattle);
    return inBattle;
  };

  it('takes what its own charge does, when raised', () => {
    const usual = charged([], true);
    expect(usual).toEqual(['center_torso', 'center_torso']);
    expect(charged([CORE_SHIELD_BLOWS], false)).toEqual(usual);
    expect(charged([CORE_SHIELD_BLOWS], true)).toEqual([
      'right_arm',
      'right_arm',
    ]);
  });
});
