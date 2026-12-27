import { DISPLACEMENT_ATTACKS } from './physicalAttacks.rows.test-helpers';
import {
  makeInput,
  canPunch,
  canCharge,
  canPush,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    describe.each(DISPLACEMENT_ATTACKS)(
      'displacement conflicts for %s',
      (_attack, check, attack) => {
        it.each([
          [
            { targetIsMakingDisplacementAttack: true },
            'TargetMakingDisplacementAttack',
          ],
          [
            { targetedByDisplacementAttackerId: 'other-attacker' },
            'TargetOfDisplacementAttack',
          ],
        ])('disallows %j', (conflict, reasonCode) => {
          expect(
            check(
              makeInput({ attackerId: 'attacker', ...attack, ...conflict }),
            ),
          ).toMatchObject({ allowed: false, reasonCode });
        });
      },
    );

    it('allows a charge on a target only this attacker is displacing', () => {
      expect(
        canCharge(
          makeInput({
            attackerId: 'attacker',
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetedByDisplacementAttackerId: 'attacker',
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
    });

    // Each case also has the later gates' flags set, so the order is checked.
    it.each([
      [
        'prone after the run gate',
        { attackerRanThisTurn: true },
        'AttackerProne',
      ],
      [
        'stuck before movement-path gates',
        {
          attackerRanThisTurn: true,
          attackerMovedBackwardThisTurn: true,
          attackerStuck: true,
        },
        'AttackerStuck',
      ],
      [
        'jumping before run, backward and prone gates',
        {
          attackerJumpedThisTurn: true,
          attackerRanThisTurn: false,
          attackerMovedBackwardThisTurn: true,
        },
        'ChargeJumpMovement',
      ],
      [
        'backward before prone-state validation',
        { attackerRanThisTurn: true, attackerMovedBackwardThisTurn: true },
        'ChargeBackwardMovement',
      ],
    ])('disallows a charge: %s', (_label, movement, reasonCode) => {
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerProne: true,
            targetDistance: 1,
            ...movement,
          }),
        ),
      ).toMatchObject({ allowed: false, reasonCode });
    });

    const push = {
      attackerId: 'attacker',
      targetId: 'target',
      attackType: 'push',
      targetDistance: 1,
    } as const;

    it.each([
      [
        { targetIsMakingDisplacementAttack: true },
        'TargetMakingDisplacementAttack',
      ],
      [
        {
          targetIsMakingDisplacementAttack: true,
          targetIsPushing: true,
          targetDisplacementAttackTargetId: 'other-target',
        },
        'TargetPushingAnotherMek',
      ],
      [
        { attackerTargetedByDisplacementAttackerId: 'other-attacker' },
        'AttackerTargetOfDisplacementAttack',
      ],
      [
        { targetedByDisplacementAttackerId: 'other-attacker' },
        'TargetOfDisplacementAttack',
      ],
    ])('disallows a push with %j', (conflict, reasonCode) => {
      expect(canPush(makeInput({ ...push, ...conflict }))).toMatchObject({
        allowed: false,
        reasonCode,
      });
    });

    it('allows a legal counter-push', () => {
      expect(
        canPush(
          makeInput({
            ...push,
            attackerTargetedByDisplacementAttackerId: 'target',
            targetIsMakingDisplacementAttack: true,
            targetIsPushing: true,
            targetDisplacementAttackTargetId: 'attacker',
            targetedByDisplacementAttackerId: 'attacker',
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
    });
  });
});
