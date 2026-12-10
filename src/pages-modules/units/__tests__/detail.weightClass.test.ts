import { resolveWeightClass } from '@/pages-modules/units/detail.parse';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';

import type { UnitData } from '../detail.types';

/** An API custom-unit record: it has no weight class column. */
function record(
  unitType: string,
  tonnage: number,
  parsedData: Record<string, unknown>,
): UnitData {
  return {
    id: 'saved',
    chassis: 'Saved',
    variant: 'Fixture',
    tonnage,
    techBase: TechBase.INNER_SPHERE,
    era: '3025',
    rulesLevel: RulesLevel.STANDARD,
    unitType,
    currentVersion: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    data: JSON.stringify(parsedData),
    parsedData,
  } as unknown as UnitData;
}

// ROADMAP 3.2.9: saved vehicles take the vehicle owner's class (pinned
// EntityWeightClass), never the Mek bands (<=35 Light, Ultralight under 10 t).
describe('resolveWeightClass for saved custom vehicles', () => {
  it.each([
    ['Vehicle', 37, 'Tracked', WeightClass.LIGHT],
    ['VTOL', 8, 'VTOL', WeightClass.LIGHT],
    ['Vehicle', 120, 'Naval', WeightClass.SUPERHEAVY],
    ['Support Vehicle', 4.5, 'Wheeled', WeightClass.SMALL_SUPPORT],
    ['Support Vehicle', 60, 'Hover', WeightClass.LARGE_SUPPORT],
    ['Support Vehicle', 60, 'Tracked', WeightClass.MEDIUM_SUPPORT],
  ])('a %s of %s t (%s) is %s', (unitType, tonnage, motionType, expected) => {
    expect(resolveWeightClass(record(unitType, tonnage, { motionType }))).toBe(
      expected,
    );
  });

  it('keeps the Mek bands for BattleMechs', () => {
    expect(resolveWeightClass(record('BattleMech', 50, {}))).toBe(
      WeightClass.MEDIUM,
    );
  });
});
