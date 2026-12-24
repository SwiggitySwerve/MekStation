import { assertMatchVehiclesCanBattle } from '../matchVehicleAdmission';

it.each(['gunemplacements:x', 'buildings:x', 'handheld:x'])(
  'refuses a hosted battle with %s and says why',
  async (unitRef) => {
    await expect(
      assertMatchVehiclesCanBattle([{ unitId: 'u1', unitRef, side: 'player' }]),
    ).rejects.toThrow(/are for look-up only/);
  },
);

it.each([
  'infantry:foot-platoon-rifle',
  'battlearmor:elemental-battle-armor-fire-[flamer]sqd5',
])('admits a hosted battle with %s', async (unitRef) => {
  await expect(
    assertMatchVehiclesCanBattle([{ unitId: 'u1', unitRef, side: 'player' }]),
  ).resolves.toBeUndefined();
});
