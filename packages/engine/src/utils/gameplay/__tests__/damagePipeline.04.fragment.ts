import {
  GameEventType,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';

import { resolveAttack, type DiceRoller } from '../gameSession';
import { declareMediumLaserAttack } from './damagePipeline.test-helpers';

describe('Damage Pipeline - Full Integration', () => {
  it('should use resolveDamage() in resolveAttack() and emit proper events', () => {
    let session = declareMediumLaserAttack({
      abilities: ['edge_when_headhit'],
      edgePointsRemaining: 1,
    });
    let rollCount = 0;
    const deterministicRoller: DiceRoller = () => {
      rollCount++;
      if (rollCount === 1) {
        return { dice: [6, 6], total: 12, isSnakeEyes: false, isBoxcars: true };
      }
      return { dice: [4, 3], total: 7, isSnakeEyes: false, isBoxcars: false };
    };

    const attackEvent = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;

    session = resolveAttack(session, attackEvent, deterministicRoller);

    const resolvedEvents = session.events.filter(
      (e) => e.type === GameEventType.AttackResolved,
    );
    expect(resolvedEvents.length).toBe(1);

    const damageEvents = session.events.filter(
      (e) => e.type === GameEventType.DamageApplied,
    );
    expect(damageEvents.length).toBeGreaterThan(0);

    const damagePayload = damageEvents[0].payload as IDamageAppliedPayload;
    expect(damagePayload.unitId).toBe('target');
    expect(damagePayload.damage).toBeGreaterThanOrEqual(0);
    expect(typeof damagePayload.locationDestroyed).toBe('boolean');
  });

  it('spends target Edge to replace a head-hit location in resolveAttack()', () => {
    let session = declareMediumLaserAttack({
      abilities: ['edge_when_headhit'],
      edgePointsRemaining: 1,
    });

    let rollCount = 0;
    const deterministicRoller: DiceRoller = () => {
      rollCount++;
      if (rollCount === 1 || rollCount === 2) {
        return { dice: [6, 6], total: 12, isSnakeEyes: false, isBoxcars: true };
      }
      return { dice: [3, 4], total: 7, isSnakeEyes: false, isBoxcars: false };
    };

    const attackEvent = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;

    session = resolveAttack(session, attackEvent, deterministicRoller);

    const resolved = session.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;

    expect(resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      edgeReroll: true,
      edgeSuperseded: true,
      edgeTrigger: 'edge_when_headhit',
      edgePointsRemaining: 0,
      edgeSupersededLocation: 'head',
      edgeSupersededRoll: 12,
    });
    expect(session.currentState.units.target.edgePointsRemaining).toBe(0);
    const appliedLocations = session.events
      .filter((e) => e.type === GameEventType.DamageApplied)
      .map((e) => (e.payload as IDamageAppliedPayload).location);
    expect(appliedLocations).not.toContain('head');
    expect(appliedLocations).toContain('center_torso');
  });

  it('spends target Edge to replace a TAC location in resolveAttack without stale TAC critical effects', () => {
    let session = declareMediumLaserAttack({
      abilities: ['edge_when_tac'],
      edgePointsRemaining: 1,
    });

    let rollCount = 0;
    const deterministicRoller: DiceRoller = () => {
      rollCount++;
      if (rollCount === 1) {
        return { dice: [6, 6], total: 12, isSnakeEyes: false, isBoxcars: true };
      }
      if (rollCount === 2) {
        return { dice: [1, 1], total: 2, isSnakeEyes: true, isBoxcars: false };
      }
      return { dice: [4, 4], total: 8, isSnakeEyes: false, isBoxcars: false };
    };

    const attackEvent = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;

    session = resolveAttack(session, attackEvent, deterministicRoller);

    const resolved = session.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;

    expect(resolved).toMatchObject({
      hit: true,
      location: 'left_torso',
      edgeReroll: true,
      edgeSuperseded: true,
      edgeTrigger: 'edge_when_tac',
      edgePointsRemaining: 0,
      edgeSupersededLocation: 'center_torso',
      edgeSupersededRoll: 2,
    });
    expect(session.currentState.units.target.edgePointsRemaining).toBe(0);
    expect(
      session.events.some((e) => e.type === GameEventType.CriticalHitResolved),
    ).toBe(false);
    expect(
      session.events.some((e) => e.type === GameEventType.ComponentDestroyed),
    ).toBe(false);
  });
});
