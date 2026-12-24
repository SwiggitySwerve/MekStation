import { assertMatchVehiclesCanBattle } from '../matchVehicleAdmission';

it.each(['gunemplacements:x', 'buildings:x', 'handheld:x'])(
  'refuses a hosted battle with %s and says why',
  async (unitRef) => {
    await expect(
      assertMatchVehiclesCanBattle([{ unitId: 'u1', unitRef, side: 'player' }]),
    ).rejects.toThrow(/are for look-up only/);
  },
);

it.each(['infantry:foot-platoon-rifle', 'battlearmor:any-squad'])(
  'refuses a hosted battle with %s and says why',
  async (unitRef) => {
    await expect(
      assertMatchVehiclesCanBattle([
        { unitId: 'u1', unitRef, side: 'player', name: 'Second Platoon' },
      ]),
    ).rejects.toThrow(
      'Second Platoon is infantry, and hosted battles cannot use infantry or battle armor yet.',
    );
  },
);
