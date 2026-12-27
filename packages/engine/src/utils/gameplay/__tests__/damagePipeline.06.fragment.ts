import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';

import { resolveAttack, type DiceRoller } from '../gameSession';
import { declareMediumLaserAttack } from './damagePipeline.test-helpers';

describe('Damage Pipeline - Full Integration', () => {
  it('halves resolveAttack damage on Low Profile glancing blows', () => {
    let session = declareMediumLaserAttack({
      unitQuirks: ['low_profile'],
    });

    const attackEvent = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;
    const toHitNumber = (attackEvent.payload as IAttackDeclaredPayload)
      .toHitNumber;

    let rollCount = 0;
    const deterministicRoller: DiceRoller = () => {
      rollCount++;
      if (rollCount === 1) {
        return {
          dice: [3, toHitNumber - 2],
          total: toHitNumber + 1,
          isSnakeEyes: false,
          isBoxcars: false,
        };
      }
      return { dice: [3, 4], total: 7, isSnakeEyes: false, isBoxcars: false };
    };

    session = resolveAttack(session, attackEvent, deterministicRoller);

    const resolved = session.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;
    const damage = session.events.find(
      (e) => e.type === GameEventType.DamageApplied,
    )?.payload as IDamageAppliedPayload;

    expect(resolved).toMatchObject({
      hit: true,
      roll: toHitNumber + 1,
      toHitNumber,
      damage: 2,
      location: 'center_torso',
    });
    expect(damage).toMatchObject({
      unitId: 'target',
      location: 'center_torso',
      damage: 2,
    });
  });
});
