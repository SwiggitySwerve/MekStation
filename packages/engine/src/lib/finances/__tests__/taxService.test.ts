import { describe, it, expect } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import {
  calculateTaxes,
  calculateProfits,
  calculateMonthlyOverhead,
  calculateFoodAndHousing,
} from '../taxService';
import { oldCampaignOptions } from './oldCampaignOptions.test-support';
import { makeRosterEntry, makeVaultPilot } from './rosterFixtures.test-support';

describe('taxService', () => {
  // A minimal campaign for calculateTaxes / calculateProfits.
  function createTestCampaign(overrides: Partial<ICampaign> = {}): ICampaign {
    return {
      id: 'test-campaign',
      name: 'Test Campaign',
      currentDate: new Date('3025-01-01'),
      factionId: 'mercenary',
      forces: new Map(),
      rootForceId: 'root-force',
      missions: new Map(),
      finances: {
        transactions: [],
        balance: new Money(0),
      },
      factionStandings: {},
      shoppingList: { items: [] },
      options: { ...oldCampaignOptions(), startingFunds: 100000 },
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      ...overrides,
      campaignType: CampaignType.MERCENARY,
      unitCombatStates: overrides.unitCombatStates ?? {},
    };
  }

  const withBalance = (balance: number, useTaxes = true) => {
    const { options } = createTestCampaign();
    return createTestCampaign({
      finances: { transactions: [], balance: new Money(balance) },
      options: { ...options, useTaxes },
    });
  };

  describe('calculateTaxes', () => {
    it.each([
      ['calculate tax on positive profit', 110000, true, 1000],
      ['return zero tax when useTaxes is false', 110000, false, 0],
      ['return zero tax on negative profit', 90000, true, 0],
      ['return zero tax on zero profit', 100000, true, 0],
    ])('should %s', (_name, balance, useTaxes, expected) => {
      const tax = calculateTaxes(withBalance(balance, useTaxes));
      expect(tax.amount).toBe(expected);
    });
  });

  describe('calculateProfits', () => {
    it.each([
      ['positive', 150000, 50000],
      ['negative', 50000, -50000],
      ['zero', 100000, 0],
    ])('should calculate %s profit', (_name, balance, expected) => {
      expect(calculateProfits(withBalance(balance)).amount).toBe(expected);
    });
  });

  describe('calculateMonthlyOverhead', () => {
    // One PILOT at regular XP (500) = 1500 salary; 5% overhead = 75
    it.each([
      ['calculate overhead as 5% of salary total', true, 75],
      ['return zero overhead when salaries are disabled', false, 0],
    ])('should %s', (_name, payForSalaries, expected) => {
      const entries = [
        makeRosterEntry({
          pilotId: 'pilot-1',
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
      ];
      const pilotsMap = new Map([
        ['pilot-1', makeVaultPilot(500, { id: 'pilot-1' })],
      ]);
      const options = {
        ...createTestCampaign().options,
        payForSalaries,
        overheadPercent: 5,
      };

      const overhead = calculateMonthlyOverhead(entries, pilotsMap, options);
      expect(overhead.amount).toBe(expected);
    });
  });

  describe('calculateFoodAndHousing', () => {
    const BOTH = { food: true, housing: true };

    it('charges food and housing apart', () => {
      const entries = [
        makeRosterEntry({ pilotId: 'pilot-1' }),
        makeRosterEntry({
          pilotId: 'officer-1',
          primaryRole: CampaignPersonnelRole.ADMIN_COMMAND,
        }),
      ];
      const cost = (food: boolean, housing: boolean) =>
        calculateFoodAndHousing(entries, { food, housing }).amount;
      expect(cost(true, false)).toBe(240 + 480);
      expect(cost(false, true)).toBe(312 + 780);
      expect(cost(false, false)).toBe(0);
    });

    it('should calculate food/housing for officer (ADMIN_COMMAND role)', () => {
      const entries = [
        makeRosterEntry({
          pilotId: 'officer-1',
          primaryRole: CampaignPersonnelRole.ADMIN_COMMAND,
          status: CampaignPilotStatus.Active,
        }),
      ];

      const cost = calculateFoodAndHousing(entries, BOTH);
      expect(cost.amount).toBe(1260);
    });

    it('should calculate food/housing for enlisted (non-officer role)', () => {
      const entries = [
        makeRosterEntry({
          pilotId: 'pilot-1',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Active,
        }),
      ];

      const cost = calculateFoodAndHousing(entries, BOTH);
      expect(cost.amount).toBe(552);
    });

    it('should skip KIA personnel', () => {
      // One alive pilot (enlisted) + one KIA pilot — KIA does not incur food/housing costs
      const entries = [
        makeRosterEntry({
          pilotId: 'pilot-1',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Active,
        }),
        makeRosterEntry({
          pilotId: 'kia-1',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.KIA,
        }),
      ];

      const cost = calculateFoodAndHousing(entries, BOTH);
      expect(cost.amount).toBe(552);
    });

    it('should include Wounded, Critical, and MIA personnel', () => {
      const entries = [
        makeRosterEntry({
          pilotId: 'p1',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Wounded,
        }),
        makeRosterEntry({
          pilotId: 'p2',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Critical,
        }),
        makeRosterEntry({
          pilotId: 'p3',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.MIA,
        }),
      ];

      const cost = calculateFoodAndHousing(entries, BOTH);
      expect(cost.amount).toBe(552 * 3);
    });

    it('should calculate total for multiple personnel (1 officer + 2 enlisted)', () => {
      const entries = [
        makeRosterEntry({
          pilotId: 'officer-1',
          primaryRole: CampaignPersonnelRole.ADMIN_COMMAND,
          status: CampaignPilotStatus.Active,
        }),
        makeRosterEntry({
          pilotId: 'pilot-1',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Active,
        }),
        makeRosterEntry({
          pilotId: 'pilot-2',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Active,
        }),
      ];

      const cost = calculateFoodAndHousing(entries, BOTH);
      const expected = 1260 + 552 * 2;
      expect(cost.amount).toBe(expected);
    });
  });
});
