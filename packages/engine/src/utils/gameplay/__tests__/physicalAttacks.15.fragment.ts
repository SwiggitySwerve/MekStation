import { makeInput, canPush } from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it.each(['building', 'fuelTank'] as const)(
      'disallows a push against a %s',
      (targetObjectType) => {
        expect(
          canPush(
            makeInput({
              attackType: 'push',
              targetObjectType,
              targetDistance: 1,
            }),
          ),
        ).toMatchObject({
          allowed: false,
          reasonCode: 'TargetBuilding',
        });
      },
    );
  });
});
