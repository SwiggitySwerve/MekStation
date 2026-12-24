import { recordSheetHeatDissipation } from '../recordSheetLiveFacts';

// The attack composer's heat preview reads this dissipation.
describe('heat preview of switched on radical heat sinks', () => {
  const dissipation = (on: boolean, heatSinksDestroyed: number) =>
    recordSheetHeatDissipation(
      15,
      { heatSinkType: 'double' },
      {
        hasRadicalHeatSinks: true,
        radicalHeatSinksOn: on,
        destroyedLocations: [],
        componentDamage: { heatSinksDestroyed } as never,
      },
    );

  it('adds one point for each working heat sink', () => {
    expect(dissipation(false, 0)).toBe(30);
    expect(dissipation(true, 0)).toBe(45);
    expect(dissipation(true, 2)).toBe(39);
  });
});
