/**
 * Per-change smoke test for implement-physical-attack-phase.
 *
 * Asserts the session-level wiring of physical attacks:
 * - declarePhysicalAttack emits PhysicalAttackDeclared
 * - resolveAllPhysicalAttacks rolls + emits PhysicalAttackResolved
 * - On hit: DamageApplied + PSRTriggered (PhysicalAttackTarget)
 * - On miss (kick): PSRTriggered (kick_miss) for attacker
 * - Restriction: punching with arm that fired weapons → no
 *   PhysicalAttackDeclared (rejected with hit:false roll:0)
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IPSRTriggeredPayload,
  type IDamageAppliedPayload,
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
  center_torso: 20,
  left_torso: 15,
  right_torso: 15,
  left_arm: 10,
  right_arm: 10,
  left_leg: 12,
  right_leg: 12,
};
describe('implement-physical-attack-phase — smoke test', () => {
  it('declarePhysicalAttack emits PhysicalAttackDeclared with attackType + TN', () => {
    let session = setupPhysicalPhase();
    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 50,
      targetTonnage: 75,
      pilotingSkill: 4,
      arm: 'right',
      hexesMoved: 0,
      weaponsFiredFromArm: [],
    };
    session = declarePhysicalAttack(
      session,
      'attacker',
      'target',
      'punch',
      ctx,
    );

    const declared = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PhysicalAttackDeclared,
    );
    expect(declared).toBeDefined();
    const payload = declared!.payload as IPhysicalAttackDeclaredPayload;
    expect(payload.attackerId).toBe('attacker');
    expect(payload.targetId).toBe('target');
    expect(payload.attackType).toBe('punch');
    expect(payload.toHitNumber).toBe(4);
  });

  it('resolveAllPhysicalAttacks (kick hit) emits PhysicalAttackResolved + DamageApplied + target PSR', () => {
    // Use a kick: per canonical TT a kick on hit causes a target PSR
    // (punch does not — punch damage table sets `targetPSR: false`).
    // Kick damage = floor(50/5) = 10. Kick TN base = piloting - 2 = 2;
    // max-roll guarantees hit.
    let session = setupPhysicalPhase();
    session = seedArmor(session, 'target', heavyArmor, heavyStructure);

    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 50,
      targetTonnage: 75,
      pilotingSkill: 4,
      hexesMoved: 0,
      weaponsFiredFromArm: [],
    };
    session = declarePhysicalAttack(session, 'attacker', 'target', 'kick', ctx);

    const ctxMap = new Map<string, IPhysicalAttackContext>([['attacker', ctx]]);
    session = resolveAllPhysicalAttacks(
      session,
      ctxMap,
      mockDiceRoller([
        { dice: [6, 0], total: 6 }, // d6 #1 of to-hit
        { dice: [6, 0], total: 6 }, // d6 #2 of to-hit (12 total, hit)
        { dice: [1, 0], total: 1 }, // kick hit-location d6 → right_leg
      ]),
    );

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PhysicalAttackResolved,
    );
    expect(resolved).toBeDefined();
    const resolvedPayload = resolved!.payload as IPhysicalAttackResolvedPayload;
    expect(resolvedPayload.hit).toBe(true);
    expect(resolvedPayload.attackType).toBe('kick');
    // Kick damage: floor(50/5) = 10
    expect(resolvedPayload.damage).toBe(10);

    // DamageApplied with damage > 0 (real, not seed)
    const damageEvents = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.DamageApplied &&
        (e.payload as IDamageAppliedPayload).damage > 0,
    );
    expect(damageEvents.length).toBeGreaterThan(0);

    // Target PSR queued (kicks always trigger target PSR per canonical
    // damage table in physicalAttacks/damage.ts).
    const psr = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource === PSRTrigger.Kicked,
    );
    expect(psr).toBeDefined();
  });

  it('kick miss queues a kick_miss PSR for the attacker', () => {
    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 50,
      targetTonnage: 75,
      pilotingSkill: 4,
      hexesMoved: 0,
      weaponsFiredFromArm: [],
    };
    // The kick needs piloting - 2, so at piloting 12 a roll of 2 misses.
    const ctxHardKick: IPhysicalAttackContext = {
      ...ctx,
      pilotingSkill: 12,
    };
    let session = setupPhysicalPhase();
    session = declarePhysicalAttack(
      session,
      'attacker',
      'target',
      'kick',
      ctxHardKick,
    );

    const ctxMap = new Map<string, IPhysicalAttackContext>([
      ['attacker', ctxHardKick],
    ]);
    session = resolveAllPhysicalAttacks(
      session,
      ctxMap,
      mockDiceRoller([
        { dice: [1, 0], total: 1 },
        { dice: [1, 0], total: 1 },
      ]),
    );

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PhysicalAttackResolved,
    );
    const resolvedPayload = resolved!.payload as IPhysicalAttackResolvedPayload;
    expect(resolvedPayload.hit).toBe(false);

    const kickMissPSR = session.events.find(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource === 'kick_miss',
    );
    expect(kickMissPSR).toBeDefined();
  });

  it('punch restriction: arm that fired weapons cannot punch (no PhysicalAttackDeclared)', () => {
    let session = setupPhysicalPhase();
    const ctx: IPhysicalAttackContext = {
      attackerTonnage: 50,
      targetTonnage: 75,
      pilotingSkill: 4,
      arm: 'right',
      hexesMoved: 0,
      weaponsFiredFromArm: ['ml-1'], // arm fired a weapon → can't punch
    };
    session = declarePhysicalAttack(
      session,
      'attacker',
      'target',
      'punch',
      ctx,
    );

    // Restriction emits PhysicalAttackResolved with hit:false roll:0
    // (per gameSessionPhysical.ts comment); NO PhysicalAttackDeclared.
    const declared = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.PhysicalAttackDeclared,
    );
    expect(declared).toHaveLength(0);

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PhysicalAttackResolved,
    );
    expect(resolved).toBeDefined();
    const payload = resolved!.payload as IPhysicalAttackResolvedPayload;
    expect(payload.hit).toBe(false);
    expect(payload.toHitNumber).toBe(Infinity);
  });
});
