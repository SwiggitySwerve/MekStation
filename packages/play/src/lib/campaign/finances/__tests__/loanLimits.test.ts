/** What lenders ask, by MekHQ's table (Loan.java:313-383 at e7adc2c6f). */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel as Level } from '@/types/campaign/markets/marketTypes';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { rosterEntry } from '../../processors/__tests__/planBattleOutcome.scenarios';
import { companyValue } from '../companyValue';
import { loanCollateral, loanLimits, loanRefusal } from '../loanLimits';

/** A new 'Mech of 20,000,000 C-bills sells for half of it at quality D. */
function campaign(changes: object = {}, options: object = {}) {
  return {
    options: {
      ...createDefaultCampaignOptions(),
      usedPartPriceMultiplierD: 0.5,
      ...options,
    },
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    unitCombatStates: {},
    unitMaintenance: { atlas: { quality: PartQuality.D } },
    unitMaxStates: {
      atlas: {
        unitId: 'atlas',
        newPrice: { cBills: 20_000_000, priceGroup: 'mech/assault' },
      },
      unknown: { unitId: 'unknown' },
    },
    ...changes,
  } as unknown as ICampaignWithCommand;
}

const people = (...levels: Level[]) =>
  levels.map((experienceLevel, index) =>
    rosterEntry(`p${index}`, {
      primaryRole: CampaignPersonnelRole.TECH,
      experienceLevel,
    }),
  );

const limitsOf = (
  roster: readonly ICampaignRosterEntry[],
  from: ICampaignWithCommand = campaign(),
) => {
  const limits = loanLimits(from, roster, new Map());
  if (!limits) throw new Error('no limits');
  return limits;
};

it('is off in a campaign without the option', () => {
  const old = campaign({}, { loanLimits: undefined });
  expect(loanLimits(old, people(Level.REGULAR), new Map())).toBeUndefined();
  expect(createDefaultCampaignOptions().loanLimits).toBe(true);
});

it.each([
  // Who, lowest interest, years, security at 10, 20, 35 and 60 percent.
  ['nobody', [], undefined, 15, 1, [380, 305, 80, 68]],
  ['green', [Level.GREEN], 'Green', 10, 2, [210, 60, 53, 40]],
  ['regular', [Level.REGULAR], 'Regular', 10, 3, [210, 60, 53, 40]],
  ['veteran', [Level.VETERAN], 'Veteran', 10, 4, [210, 60, 53, 40]],
  ['elite', [Level.ELITE], 'Elite', 5, 5, [90, 35, 20, 20]],
])(
  'asks %s for these terms',
  (_who, levels, experience, lowest, years, security) => {
    const limits = limitsOf(people(...(levels as Level[])));
    expect(limits.experience).toBe(experience);
    expect(limits).toMatchObject({
      lowestInterest: lowest,
      longestYears: years,
      longestDays: years * 365,
    });
    expect([10, 20, 35, 60].map(limits.securityAt)).toEqual(security);
  },
);

it('takes the average of the people', () => {
  // Green 1 and Elite 4 twice: 3 on average, Veteran.
  const mixed = people(Level.GREEN, Level.ELITE, Level.ELITE);
  expect(limitsOf(mixed).experience).toBe('Veteran');
});

it('lends against what no other loan has pledged', () => {
  const regular = people(Level.REGULAR);
  expect(companyValue(campaign())).toEqual({ units: 10_000_000, parts: 0 });
  // 210% at 10% interest, 60% at 20%.
  expect(limitsOf(regular).mostAt(10)).toBe(4_761_904);
  expect(limitsOf(regular).mostAt(20)).toBe(16_666_666);
  const pledged = campaign({
    loans: [
      { status: 'active', collateral: 4_000_000 },
      { status: 'repaid', collateral: 5_000_000 },
      // Taken before there were limits.
      { status: 'active' },
    ],
  });
  expect(limitsOf(regular, pledged)).toMatchObject({
    owned: 10_000_000,
    pledged: 4_000_000,
  });
  expect(limitsOf(regular, pledged).mostAt(20)).toBe(10_000_000);
  const overdrawn = campaign({
    loans: [{ status: 'active', collateral: 11_000_000 }],
  });
  expect(limitsOf(regular, overdrawn).mostAt(20)).toBe(0);
});

it('counts the parts in stores', () => {
  const lots = [{ inventoryId: 'a', partId: 'ppc', partName: 'PPC' }];
  const { parts } = companyValue(
    campaign({ partsInventory: lots.map((lot) => ({ ...lot, quantity: 2 })) }),
  );
  // Two of 200,000 each at quality D.
  expect(parts).toBe(200_000);
});

it('refuses what lenders do not give, and pledges the rest', () => {
  const limits = limitsOf(people(Level.REGULAR));
  const loan = { principal: 4_761_904, interestRate: 0.1, termDays: 1095 };
  expect(loanRefusal(limits, loan)).toBeUndefined();
  expect(loanCollateral(limits, loan.principal, 0.1)).toBe(9_999_999);
  expect(loanRefusal(limits, { ...loan, interestRate: 0.099 })).toBe(
    'Lenders ask for at least 10% interest.',
  );
  expect(loanRefusal(limits, { ...loan, termDays: 1096 })).toBe(
    'Lenders give at most 1,095 days.',
  );
  expect(loanRefusal(limits, { ...loan, principal: 4_761_905 })).toBe(
    'At 10% interest lenders give at most 4,761,904 C-bills.',
  );
});
