import { assertMatchVehiclesCanBattle } from '../matchVehicleAdmission';

it('refuses a hosted battle with a gun emplacement and says why', async () => {
  await expect(
    assertMatchVehiclesCanBattle([
      { unitId: 'u1', unitRef: 'gunemplacements:x', side: 'player' },
    ]),
  ).rejects.toThrow(/Gun emplacements are for look-up only/);
});

it.each([
  'infantry:foot-platoon-rifle',
  'battlearmor:elemental-battle-armor-fire-[flamer]sqd5',
])('admits a hosted battle with %s', async (unitRef) => {
  await expect(
    assertMatchVehiclesCanBattle([{ unitId: 'u1', unitRef, side: 'player' }]),
  ).resolves.toBeUndefined();
});
