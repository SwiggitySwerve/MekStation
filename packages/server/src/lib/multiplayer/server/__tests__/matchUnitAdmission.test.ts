import { assertMatchUnitsCanBattle } from '../matchUnitAdmission';

it('refuses a hosted battle with a gun emplacement and says why', () => {
  expect(() =>
    assertMatchUnitsCanBattle([
      { unitId: 'u1', unitRef: 'gunemplacements:x', side: 'player' },
    ]),
  ).toThrow(/Gun emplacements are for look-up only/);
});

it.each([
  'infantry:foot-platoon-rifle',
  'battlearmor:elemental-battle-armor-fire-[flamer]sqd5',
  'vehicles:devastator-ii-superheavy-tank',
])('admits a hosted battle with %s', (unitRef) => {
  expect(() =>
    assertMatchUnitsCanBattle([{ unitId: 'u1', unitRef, side: 'player' }]),
  ).not.toThrow();
});
