import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { calculateTotalMonthlySalary } from '@/lib/finances/salaryService';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { recruitRosterEntry } from '../hiredRecruit';
import { generateDefaultSkills, offerHireCost } from '../personnelMarket';

const DATE = new Date('3025-01-01T00:00:00.000Z');
const LEVELS = Object.values(MarketExperienceLevel);
const { PILOT, MEK_TECH, DOCTOR } = CampaignPersonnelRole;

function offer(role: CampaignPersonnelRole, level: MarketExperienceLevel) {
  return {
    id: `offer-${role}-${level}`,
    name: 'Kai Allard',
    role,
    experienceLevel: level,
    skills: generateDefaultSkills(role, level),
  };
}

const newOptions = createDefaultCampaignOptions();
const oldOptions: ICampaignOptions = {
  ...newOptions,
  hirePriceRule: undefined,
  hireTrainingMultiplier: undefined,
};
const price = (
  options: ICampaignOptions,
  role: CampaignPersonnelRole,
  level: MarketExperienceLevel,
) => offerHireCost(options, offer(role, level), DATE);

describe('offerHireCost', () => {
  it('keeps the fixed prices for a save without the rule', () => {
    const { GREEN, VETERAN } = MarketExperienceLevel;
    expect(price(oldOptions, PILOT, GREEN)).toBe(25_000);
    expect(price(oldOptions, PILOT, VETERAN)).toBe(100_000);
    expect(price(oldOptions, MEK_TECH, VETERAN)).toBe(60_000);
  });

  it.each(['skill', 'earned'] as const)(
    'charges two months of the salary paid after the hire (%s experience)',
    (salaryExperienceRule) => {
      const options = {
        ...newOptions,
        useRoleBasedSalaries: true,
        salaryExperienceRule,
      };
      for (const role of [PILOT, MEK_TECH, DOCTOR]) {
        for (const level of LEVELS) {
          const hired = recruitRosterEntry(offer(role, level), DATE);
          const paid = calculateTotalMonthlySalary([hired], new Map(), options)
            .total.amount;
          expect(paid).toBeGreaterThan(0);
          expect(price(options, role, level)).toBe(Math.round(2 * paid));
        }
      }
    },
  );

  it('goes by the salary table even where the campaign pays everyone alike', () => {
    const { GREEN, ELITE } = MarketExperienceLevel;
    const byRole = { ...newOptions, useRoleBasedSalaries: true };
    for (const level of LEVELS)
      expect(price(newOptions, DOCTOR, level)).toBe(
        price(byRole, DOCTOR, level),
      );
    expect(price(newOptions, DOCTOR, ELITE)).toBeGreaterThan(
      price(newOptions, DOCTOR, GREEN),
    );
  });

  it('charges the training a recruit arrives with, times the multiplier', () => {
    const options = { ...newOptions, hirePriceRule: 'training' as const };
    const { GREEN, REGULAR, VETERAN } = MarketExperienceLevel;
    // Support staff: Regular 100 SP, Veteran 100 + 200 SP, at 10,000 each.
    expect(price(options, MEK_TECH, GREEN)).toBe(0);
    expect(price(options, MEK_TECH, REGULAR)).toBe(1_500_000);
    expect(price(options, DOCTOR, VETERAN)).toBe(4_500_000);
    // Gunnery 5 is Green and piloting 5 is Regular (100 SP).
    expect(price(options, PILOT, GREEN)).toBe(1_500_000);
    // Gunnery 4 is Regular (100), piloting 4 is Veteran (300).
    expect(price(options, PILOT, REGULAR)).toBe(6_000_000);
    expect(
      price({ ...options, hireTrainingMultiplier: 0.5 }, PILOT, REGULAR),
    ).toBe(2_000_000);
  });
});
