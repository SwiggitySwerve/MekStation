import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRankSystem } from '@/types/campaign/ranks/rankTypes';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  getRankPayMultiplier,
  getPersonMonthlySalaryWithRank,
  getNumShares,
} from '@/lib/campaign/ranks/rankPay';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { createRanks } from '@/types/campaign/ranks/rankTypes';
import { PilotStatus } from '@/types/pilot/PilotInterfaces';
import { PilotType } from '@/types/pilot/PilotInterfaces';

// =============================================================================
// Mock Rank System
// =============================================================================

const mockSystem: IRankSystem = {
  code: 'TEST',
  name: 'Test',
  description: 'Test',
  type: 'default',
  officerCut: 31,
  ranks: createRanks({
    0: { names: { mekwarrior: 'None' }, officer: false, payMultiplier: 1.0 },
    5: {
      names: { mekwarrior: 'Sergeant' },
      officer: false,
      payMultiplier: 1.1,
    },
    31: {
      names: { mekwarrior: 'Lieutenant' },
      officer: true,
      payMultiplier: 1.4,
    },
    35: { names: { mekwarrior: 'Captain' }, officer: true, payMultiplier: 1.6 },
    40: { names: { mekwarrior: 'Colonel' }, officer: true, payMultiplier: 2.0 },
  }),
};

// =============================================================================
// Test factories
// =============================================================================

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-001',
    pilotName: 'Test Person',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

function makePilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: 'pilot-001',
    name: 'Test Person',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
    ...overrides,
  };
}

// =============================================================================
// getRankPayMultiplier Tests
// =============================================================================

describe('getRankPayMultiplier', () => {
  it('should return 1.0 for rank 0 (None)', () => {
    const entry = makeEntry({ rankIndex: 0 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.0);
  });

  it('should return 1.1 for rank 5 (Sergeant)', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.1);
  });

  it('should return 1.4 for rank 31 (Lieutenant)', () => {
    const entry = makeEntry({ rankIndex: 31 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.4);
  });

  it('should return 1.6 for rank 35 (Captain)', () => {
    const entry = makeEntry({ rankIndex: 35 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.6);
  });

  it('should return 2.0 for rank 40 (Colonel)', () => {
    const entry = makeEntry({ rankIndex: 40 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(2.0);
  });

  it('should return 1.0 for unpopulated rank (uses empty rank with 1.0 multiplier)', () => {
    const entry = makeEntry({ rankIndex: 15 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.0);
  });

  it('should return 1.0 for rank with payMultiplier of 0', () => {
    const systemWithZeroMultiplier: IRankSystem = {
      ...mockSystem,
      ranks: createRanks({
        0: { names: { mekwarrior: 'None' }, officer: false, payMultiplier: 0 },
      }),
    };
    const entry = makeEntry({ rankIndex: 0 });
    expect(getRankPayMultiplier(entry, systemWithZeroMultiplier)).toBe(1.0);
  });

  it('should return 1.0 for rank with negative payMultiplier', () => {
    const systemWithNegativeMultiplier: IRankSystem = {
      ...mockSystem,
      ranks: createRanks({
        0: {
          names: { mekwarrior: 'None' },
          officer: false,
          payMultiplier: -0.5,
        },
      }),
    };
    const entry = makeEntry({ rankIndex: 0 });
    expect(getRankPayMultiplier(entry, systemWithNegativeMultiplier)).toBe(1.0);
  });

  it('returns the multiplier from entry.rankIndex', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getRankPayMultiplier(entry, mockSystem)).toBe(1.1);
  });
});

// =============================================================================
// getPersonMonthlySalaryWithRank Tests
// =============================================================================

describe('getPersonMonthlySalaryWithRank', () => {
  it('should calculate 1000 * 1.0 = 1000 for rank 0', () => {
    const entry = makeEntry({ rankIndex: 0 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1000);
  });

  it('should calculate 1500 * 1.1 = 1650 for rank 5 (Sergeant)', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getPersonMonthlySalaryWithRank(1500, entry, mockSystem)).toBe(1650);
  });

  it('should calculate 2000 * 2.0 = 4000 for rank 40 (Colonel)', () => {
    const entry = makeEntry({ rankIndex: 40 });
    expect(getPersonMonthlySalaryWithRank(2000, entry, mockSystem)).toBe(4000);
  });

  it('should round correctly: 1000 * 1.1 = 1100', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1100);
  });

  it('should round down: 1000 * 1.4 = 1400', () => {
    const entry = makeEntry({ rankIndex: 31 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1400);
  });

  it('should round up: 1000 * 1.6 = 1600', () => {
    const entry = makeEntry({ rankIndex: 35 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1600);
  });

  it('should handle decimal rounding: 1333 * 1.1 = 1466.3 rounds to 1466', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getPersonMonthlySalaryWithRank(1333, entry, mockSystem)).toBe(1466);
  });

  it('should handle zero base salary', () => {
    const entry = makeEntry({ rankIndex: 40 });
    expect(getPersonMonthlySalaryWithRank(0, entry, mockSystem)).toBe(0);
  });

  it('should handle large base salary: 50000 * 2.0 = 100000', () => {
    const entry = makeEntry({ rankIndex: 40 });
    expect(getPersonMonthlySalaryWithRank(50000, entry, mockSystem)).toBe(
      100000,
    );
  });

  it('should handle unpopulated rank (defaults to 1.0 multiplier)', () => {
    const entry = makeEntry({ rankIndex: 15 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1000);
  });

  it('should handle fractional base salary with rounding', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getPersonMonthlySalaryWithRank(999.5, entry, mockSystem)).toBe(1099);
  });

  it('should handle very small multiplier', () => {
    const systemWithSmallMultiplier: IRankSystem = {
      ...mockSystem,
      ranks: createRanks({
        0: {
          names: { mekwarrior: 'None' },
          officer: false,
          payMultiplier: 0.1,
        },
      }),
    };
    const entry = makeEntry({ rankIndex: 0 });
    expect(
      getPersonMonthlySalaryWithRank(1000, entry, systemWithSmallMultiplier),
    ).toBe(100);
  });

  it('should handle large multiplier', () => {
    const systemWithLargeMultiplier: IRankSystem = {
      ...mockSystem,
      ranks: createRanks({
        0: {
          names: { mekwarrior: 'None' },
          officer: false,
          payMultiplier: 5.0,
        },
      }),
    };
    const entry = makeEntry({ rankIndex: 0 });
    expect(
      getPersonMonthlySalaryWithRank(1000, entry, systemWithLargeMultiplier),
    ).toBe(5000);
  });

  it('returns salary based on entry.rankIndex', () => {
    const entry = makeEntry({ rankIndex: 5 });
    expect(getPersonMonthlySalaryWithRank(1000, entry, mockSystem)).toBe(1100);
  });
});

// =============================================================================
// getNumShares Tests
// =============================================================================

describe('getNumShares', () => {
  const shares = (overrides: Partial<ICampaignRosterEntry>, pilot = null) =>
    getNumShares(makeEntry(overrides), pilot, mockSystem);

  it('gives one share to a Regular, and one to a founder on top', () => {
    expect(shares({})).toBe(1);
    expect(shares({ isFounder: true })).toBe(2);
  });

  it.each([
    [MarketExperienceLevel.GREEN, 0],
    [MarketExperienceLevel.VETERAN, 2],
    [MarketExperienceLevel.ELITE, 3],
  ])('counts experience for %s support staff', (experienceLevel, expected) => {
    expect(shares({ experienceLevel })).toBe(expected);
  });

  it.each([
    [2, 3, 3],
    [3, 4, 2],
    [4, 5, 1],
    [5, 6, 0],
  ])('reads a %s/%s pilot as %s shares', (gunnery, piloting, expected) => {
    const pilot = makePilot({ skills: { gunnery, piloting } });
    expect(getNumShares(makeEntry(), pilot, mockSystem)).toBe(expected);
  });

  it('without shares for everyone, only counts those with a Mech pilot job', () => {
    const limited = (overrides: Partial<ICampaignRosterEntry>) =>
      getNumShares(makeEntry(overrides), null, mockSystem, false);
    const tech = CampaignPersonnelRole.TECH;
    expect(limited({ primaryRole: tech, rankIndex: 40 })).toBe(0);
    expect(shares({ primaryRole: tech })).toBe(1);
    expect(limited({ primaryRole: CampaignPersonnelRole.PILOT })).toBe(1);
    expect(
      limited({
        primaryRole: tech,
        secondaryRole: CampaignPersonnelRole.PILOT,
      }),
    ).toBe(1);
  });

  it('adds one for each named officer rank up to their own', () => {
    expect(shares({ rankIndex: 30 })).toBe(1);
    expect(shares({ rankIndex: 31 })).toBe(2);
    expect(shares({ rankIndex: 40 })).toBe(4);
  });

  it.each([
    CampaignPilotStatus.KIA,
    CampaignPilotStatus.MIA,
    CampaignPilotStatus.Retired,
    CampaignPilotStatus.Deserted,
  ])('gives none to someone who is %s', (status) => {
    expect(shares({ status, isFounder: true, rankIndex: 40 })).toBe(0);
  });
});
