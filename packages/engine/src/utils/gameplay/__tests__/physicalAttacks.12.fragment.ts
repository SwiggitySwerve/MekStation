import {
  makeInput,
  canPunch,
  canCharge,
  canDFA,
  canMeleeWeapon,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it('disallows missing physical targets before other target checks', () => {
      expect(
        canPunch(
          makeInput({
            attackType: 'punch',
            targetExists: false,
            targetIsSelf: true,
            targetDistance: 0,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetMissing',
      });

      expect(
        canMeleeWeapon(
          makeInput({
            attackType: 'sword',
            targetExists: false,
            targetIsFriendly: true,
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetMissing',
      });
    });

    describe.each([
      ['destroyed', { targetDestroyed: true }, 'TargetDestroyed'],
      ['ejected', { targetEjected: true }, 'TargetEjected'],
      ['retreated', { targetRetreated: true }, 'TargetRetreated'],
    ])('%s physical targets', (_status, status, reasonCode) => {
      it.each([
        [
          'punch',
          canPunch,
          { attackType: 'punch', targetIsSelf: true, targetDistance: 0 },
        ],
        [
          'charge',
          canCharge,
          {
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetIsFriendly: true,
            targetDistance: 1,
          },
        ],
        [
          'dfa',
          canDFA,
          {
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            targetDistance: 1,
          },
        ],
        ['sword', canMeleeWeapon, { attackType: 'sword', targetDistance: 1 }],
      ] as const)(
        'disallows %s before self and friendly checks',
        (_attack, check, extra) => {
          expect(check(makeInput({ ...extra, ...status }))).toMatchObject({
            allowed: false,
            reasonCode,
          });
        },
      );
    });
  });
});
