import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  type IWeaponAttack,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';

import { declareAttack } from '../gameSessionCore';
import {
  buildMediumLaserAttack,
  firstAttackDeclaredPayload,
  setupWeaponAttackSession,
} from './declareAttack.test-helpers';

function buildSemiGuidedLRMAttack(): readonly IWeaponAttack[] {
  return [
    {
      weaponId: 'lrm-10-1',
      weaponName: 'LRM 10',
      ammoType: 'semi-guided-lrm-10',
      damage: 10,
      heat: 4,
      minRange: 6,
      shortRange: 7,
      mediumRange: 14,
      longRange: 21,
    } as unknown as IWeaponAttack,
  ];
}

describe('declareAttack to-hit state hydration', () => {
  it('threads explicit target sprinted state into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'target', {
      ...session.currentState.units.target,
      sprintedThisTurn: true,
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      [buildMediumLaserAttack()],
      3,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(3);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Target Sprinted',
          value: -1,
          source: 'target_movement',
        }),
      ]),
    );
  });

  it('threads semi-guided TAG target movement cancellation into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'target', {
      ...session.currentState.units.target,
      movementThisTurn: MovementType.Walk,
      hexesMovedThisTurn: 5,
      tagDesignated: true,
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      buildSemiGuidedLRMAttack(),
      7,
      RangeBracket.Short,
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(4);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Target Movement (TMM)',
          value: 2,
          source: 'target_movement',
        }),
        expect.objectContaining({
          name: 'Semi-guided TAG target movement',
          value: -2,
          source: 'equipment',
        }),
      ]),
    );
  });

  it('threads semi-guided TAG indirect-fire relief into declared to-hit modifiers', () => {
    const session = setupWeaponAttackSession();
    const hydratedSession = withUnitState(session, 'target', {
      ...session.currentState.units.target,
      tagDesignated: true,
    });

    const result = declareAttack(
      hydratedSession,
      'attacker',
      'target',
      buildSemiGuidedLRMAttack(),
      7,
      RangeBracket.Short,
      {
        permitted: true,
        isIndirect: true,
        basis: 'los',
        spotterId: 'spotter-1',
        toHitPenalty: 1,
      },
    );

    const payload = firstAttackDeclaredPayload(result);
    expect(payload.toHitNumber).toBe(4);
    expect(payload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Semi-guided TAG indirect fire',
          value: -1,
          source: 'equipment',
        }),
        expect.objectContaining({
          name: 'Indirect fire',
          value: 1,
          source: 'other',
        }),
      ]),
    );
  });
});
