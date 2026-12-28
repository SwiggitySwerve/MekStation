import { makeInput, canKick, canPush } from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it('allows physical targets inside the same building', () => {
      expect(
        canKick(
          makeInput({
            attackType: 'kick',
            attackerOccupiedBuildingId: 'building-east',
            targetOccupiedBuildingId: 'building-east',
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
    });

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
