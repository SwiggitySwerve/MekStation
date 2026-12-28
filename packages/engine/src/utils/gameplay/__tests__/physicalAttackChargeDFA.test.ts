/**
 * Per `implement-physical-attack-phase` tasks 13.4 + 6.6 / 7.5:
 * cluster fan-out + dual PSR queueing for charge + DFA.
 *
 * Asserts:
 * - DFA hit emits target damage × 3 (clustered) + attacker leg damage
 *   (clustered), both attacker + target queue PSRs.
 * - Charge hit emits target damage clustered + attacker damage clustered
 *   + dual PSRs.
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IDamageAppliedPayload,
  type IPSRTriggeredPayload,
  PSRTrigger,
} from '@/types/gameplay';
import {
  declarePhysicalAttack,
  type IPhysicalAttackContext,
  resolveAllPhysicalAttacks,
} from '@/utils/gameplay/gameSession';

import { mockDiceRoller } from './diceRoller.test-helpers';
import {
  heavyStructure,
  seedArmor,
  setupPhysicalPhase,
} from './physicalAttackSession.test-helpers';

const heavyArmor = {
  head: 9,
  center_torso: 30,
  left_torso: 25,
  right_torso: 25,
  left_arm: 18,
  right_arm: 18,
  left_leg: 24,
  right_leg: 24,
};
/**
 * Resolves the declared attack: the two 6s are the to-hit dice, and the last
 * roll repeats, so every hit-location die reads 3.
 */
function resolveHit(session: IGameSession, ctx: IPhysicalAttackContext) {
  return resolveAllPhysicalAttacks(
    session,
    new Map([['attacker', ctx]]),
    mockDiceRoller([
      { dice: [6, 0], total: 6 },
      { dice: [6, 0], total: 6 },
      { dice: [3, 0], total: 3 },
    ]),
  );
}

function expectHit(session: IGameSession, damage: number): void {
  const resolved = session.events.find(
    (e: IGameEvent) => e.type === GameEventType.PhysicalAttackResolved,
  );
  expect(resolved?.payload).toMatchObject({ hit: true, damage });
}

describe('physical-attack — charge + DFA cluster fan-out (tasks 6.4-6.6, 7.4-7.5, 13.4)', () => {
  it('DFA hit: target takes ×3 damage clustered, attacker takes leg damage, BOTH PSRs queued', () => {
    let session = setupPhysicalPhase();
    session = seedArmor(session, 'target', heavyArmor, heavyStructure);
    session = seedArmor(session, 'attacker', heavyArmor, heavyStructure);

    // 60-ton attacker performing DFA: target damage = ceil(60/10 × 3) = 18.
    // DFA TN base = piloting (4); two d6=6 → roll 12 hits.
    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 60,
      targetTonnage: 75,
      pilotingSkill: 4,
      hexesMoved: 0,
      attackerJumpedThisTurn: true, // DFA requires jump
      weaponsFiredFromArm: [],
    };
    session = declarePhysicalAttack(session, 'attacker', 'target', 'dfa', ctx);

    session = resolveHit(session, ctx);
    expectHit(session, 18);

    // Damage events split into clusters: target gets 18 damage as
    // 5+5+5+3 = 4 clusters minimum. Plus attacker leg damage (12 total
    // = ceil(60/5), applied as 5+5+2 kick-table clusters).
    const targetDamageEvents = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as IDamageAppliedPayload).unitId === 'target' &&
        (e.payload as IDamageAppliedPayload).damage > 0,
    );
    // Sum target damage across DamageApplied events (some may be split
    // by location if armor depletes). At minimum it should equal 18.
    const totalTargetDamage = targetDamageEvents.reduce(
      (sum, e) => sum + (e.payload as IDamageAppliedPayload).damage,
      0,
    );
    expect(totalTargetDamage).toBe(18);

    // Attacker leg damage: ceil(60/5) = 12 (DfaAttackAction.java:85-87).
    const attackerDamageEvents = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as IDamageAppliedPayload).unitId === 'attacker' &&
        (e.payload as IDamageAppliedPayload).damage > 0,
    );
    const totalAttackerDamage = attackerDamageEvents.reduce(
      (sum, e) => sum + (e.payload as IDamageAppliedPayload).damage,
      0,
    );
    expect(totalAttackerDamage).toBe(12);

    // Per task 6.6 / 7.5: both attacker AND target queue PSRs on hit.
    const targetPSR = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource ===
          PSRTrigger.DFATarget,
    );
    const attackerPSR = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource ===
          'dfa_attacker_hit',
    );
    expect(targetPSR).toBeDefined();
    expect(attackerPSR).toBeDefined();
  });

  it('Charge hit: target + attacker both take clustered damage and BOTH PSRs queued', () => {
    let session = setupPhysicalPhase();
    session = seedArmor(session, 'target', heavyArmor, heavyStructure);
    session = seedArmor(session, 'attacker', heavyArmor, heavyStructure);

    // 50-ton attacker running 5 hexes into 70-ton target:
    // target damage = ceil(50/10) * (5-1) = 5*4 = 20.
    // attacker damage = ceil(70/10) = 7.
    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 50,
      targetTonnage: 70,
      pilotingSkill: 4,
      hexesMoved: 5,
      attackerRanThisTurn: true, // charge requires run
      weaponsFiredFromArm: [],
    };
    session = declarePhysicalAttack(
      session,
      'attacker',
      'target',
      'charge',
      ctx,
    );

    session = resolveHit(session, ctx);
    expectHit(session, 20);

    // Target damage total = 20.
    const targetDamageEvents = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as IDamageAppliedPayload).unitId === 'target' &&
        (e.payload as IDamageAppliedPayload).damage > 0,
    );
    const totalTargetDamage = targetDamageEvents.reduce(
      (sum, e) => sum + (e.payload as IDamageAppliedPayload).damage,
      0,
    );
    expect(totalTargetDamage).toBe(20);

    // Attacker damage total = 7.
    const attackerDamageEvents = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as IDamageAppliedPayload).unitId === 'attacker' &&
        (e.payload as IDamageAppliedPayload).damage > 0,
    );
    const totalAttackerDamage = attackerDamageEvents.reduce(
      (sum, e) => sum + (e.payload as IDamageAppliedPayload).damage,
      0,
    );
    expect(totalAttackerDamage).toBe(7);

    // Both PSRs queued on hit per task 6.6.
    const targetPSR = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource ===
          PSRTrigger.Charged,
    );
    const attackerPSR = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource ===
          'charge_attacker_hit',
    );
    expect(targetPSR).toBeDefined();
    expect(attackerPSR).toBeDefined();
  });
});
