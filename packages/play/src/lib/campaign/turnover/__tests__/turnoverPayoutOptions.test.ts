import { describe, expect, it } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  createCampaign,
  type ICampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { checkTurnover } from '../turnoverCheck';

/** Hired 25 years before the check. */
const entry = (rankIndex: number): ICampaignRosterEntry => ({
  pilotId: 'p',
  pilotName: 'P',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3000-01-01'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex,
});

/**
 * The months of pay a retiring person gets at a flat 1500 a month. The dice
 * show 12 against a target of 13, so they retire and do not desert.
 */
function months(options: Partial<ICampaignOptions>, rankIndex = 0): number {
  const campaign = createCampaign('Payouts', 'mercenary', {
    useRoleBasedSalaries: false,
    payoutMonthsOfficer: undefined,
    payoutMonthsOthers: undefined,
    payoutServiceBonus: undefined,
    payoutServiceBonusPercent: undefined,
    ...options,
  });
  const at = (target: number) =>
    checkTurnover(
      entry(rankIndex),
      null,
      {
        ...campaign,
        currentDate: new Date('3025-06-15'),
        options: { ...campaign.options, turnoverFixedTargetNumber: target },
      },
      () => 0.99,
    );
  const result = at(13 - at(0).targetNumber);
  expect(result.departureType).toBe('retired');
  return result.payout.amount / 1500;
}

describe('payout options', () => {
  it('pays an old save three months and a tenth a year, officer or not', () => {
    expect(months({})).toBe(5.5);
    expect(months({}, 31)).toBe(5.5);
  });

  it('pays officers and everyone else their own months', () => {
    const options = { payoutMonthsOfficer: 8, payoutMonthsOthers: 1 };
    expect(months(options, 31)).toBe(10.5);
    expect(months(options, 30)).toBe(3.5);
  });

  it('can leave out or change the service bonus', () => {
    expect(months({ payoutServiceBonus: false })).toBe(3);
    expect(months({ payoutServiceBonusPercent: 20 })).toBe(8);
  });
});
