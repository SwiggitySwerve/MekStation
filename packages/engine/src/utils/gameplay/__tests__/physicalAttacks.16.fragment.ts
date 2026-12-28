import { DISPLACEMENT_ATTACKS } from './physicalAttacks.rows.test-helpers';
import {
  makeInput,
  calculatePhysicalToHit,
  canPunch,
  canCharge,
  canPush,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    describe.each(['building', 'fuelTank'] as const)(
      'explicit %s targets',
      (targetObjectType) => {
        it.each(DISPLACEMENT_ATTACKS)(
          'disallows %s',
          (_attack, check, attack) => {
            expect(
              check(makeInput({ ...attack, targetObjectType })),
            ).toMatchObject({
              allowed: false,
              reasonCode: 'InvalidPhysicalTarget',
            });
          },
        );
      },
    );

    it('treats explicit gun emplacements as automatic-success physical targets where source-backed', () => {
      for (const attackType of [
        'punch',
        'kick',
        'dfa',
        'hatchet',
        'sword',
        'mace',
        'lance',
        'retractable-blade',
        'flail',
        'wrecking-ball',
      ] as const) {
        const result = calculatePhysicalToHit(
          makeInput({
            attackType,
            attackerJumpedThisTurn: attackType === 'dfa' ? true : undefined,
            targetObjectType: 'gunEmplacement',
            targetDistance: 1,
          }),
        );

        expect(result).toMatchObject({
          allowed: true,
          finalToHit: 0,
          automaticHit: true,
          automaticHitReason: 'Targeting adjacent gun emplacement.',
        });
      }
    });

    it('keeps gun emplacements out of BattleMech push and charge target classes', () => {
      expect(
        canPush(
          makeInput({
            attackType: 'push',
            targetObjectType: 'gunEmplacement',
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetNotMek',
      });

      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetObjectType: 'gunEmplacement',
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetNotMek',
      });
    });

    it('disallows an attacker that sprinted', () => {
      expect(
        canPunch(
          makeInput({
            attackType: 'punch',
            attackerSprinted: true,
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({ allowed: false, reasonCode: 'AttackerSprinted' });
    });
  });
});
