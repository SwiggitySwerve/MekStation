import { describe, it, expect } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  Profession,
  type IRankSystem,
  createRanks,
} from '@/types/campaign/ranks/rankTypes';

import {
  mapRoleToProfession,
  getRankName,
  getRankNameByIndex,
  isOfficer,
  isOfficerByIndex,
  namedRankIndexes,
  rankChange,
  getTimeInRank,
  isRecentlyPromoted,
} from '../rankService';

// =============================================================================
// Shared rank system fixture
// =============================================================================

const mockRankSystem: IRankSystem = {
  code: 'TEST',
  name: 'Test System',
  description: 'For testing',
  type: 'default',
  officerCut: 31,
  ranks: createRanks({
    0: {
      names: { mekwarrior: 'None', aerospace: 'None' },
      officer: false,
      payMultiplier: 1.0,
    },
    1: {
      names: { mekwarrior: 'Private', aerospace: 'Airman', tech: 'Tech' },
      officer: false,
      payMultiplier: 1.0,
    },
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
    40: { names: { mekwarrior: 'Colonel' }, officer: true, payMultiplier: 2.0 },
  }),
};

// =============================================================================
// Factories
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

// =============================================================================
// mapRoleToProfession
// =============================================================================

describe('mapRoleToProfession', () => {
  it('maps PILOT to MEKWARRIOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.PILOT)).toBe(
      Profession.MEKWARRIOR,
    );
  });

  it('maps LAM_PILOT to MEKWARRIOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.LAM_PILOT)).toBe(
      Profession.MEKWARRIOR,
    );
  });

  it('maps PROTOMEK_PILOT to MEKWARRIOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.PROTOMEK_PILOT)).toBe(
      Profession.MEKWARRIOR,
    );
  });

  it('maps AEROSPACE_PILOT to AEROSPACE', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.AEROSPACE_PILOT)).toBe(
      Profession.AEROSPACE,
    );
  });

  it('maps CONVENTIONAL_AIRCRAFT_PILOT to AEROSPACE', () => {
    expect(
      mapRoleToProfession(CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT),
    ).toBe(Profession.AEROSPACE);
  });

  it('maps VEHICLE_DRIVER to VEHICLE', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VEHICLE_DRIVER)).toBe(
      Profession.VEHICLE,
    );
  });

  it('maps VEHICLE_CREW_VTOL to VEHICLE', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VEHICLE_CREW_VTOL)).toBe(
      Profession.VEHICLE,
    );
  });

  it('maps VEHICLE_CREW_NAVAL to NAVAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VEHICLE_CREW_NAVAL)).toBe(
      Profession.NAVAL,
    );
  });

  it('maps VESSEL_PILOT to NAVAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VESSEL_PILOT)).toBe(
      Profession.NAVAL,
    );
  });

  it('maps VESSEL_GUNNER to NAVAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VESSEL_GUNNER)).toBe(
      Profession.NAVAL,
    );
  });

  it('maps VESSEL_CREW to NAVAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VESSEL_CREW)).toBe(
      Profession.NAVAL,
    );
  });

  it('maps VESSEL_NAVIGATOR to NAVAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.VESSEL_NAVIGATOR)).toBe(
      Profession.NAVAL,
    );
  });

  it('maps BATTLE_ARMOUR to INFANTRY', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.BATTLE_ARMOUR)).toBe(
      Profession.INFANTRY,
    );
  });

  it('maps SOLDIER to INFANTRY', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.SOLDIER)).toBe(
      Profession.INFANTRY,
    );
  });

  it('maps TECH to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.TECH)).toBe(
      Profession.TECH,
    );
  });

  it('maps MEK_TECH to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.MEK_TECH)).toBe(
      Profession.TECH,
    );
  });

  it('maps MECHANIC to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.MECHANIC)).toBe(
      Profession.TECH,
    );
  });

  it('maps AERO_TEK to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.AERO_TEK)).toBe(
      Profession.TECH,
    );
  });

  it('maps BA_TECH to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.BA_TECH)).toBe(
      Profession.TECH,
    );
  });

  it('maps ASTECH to TECH', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ASTECH)).toBe(
      Profession.TECH,
    );
  });

  it('maps DOCTOR to MEDICAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.DOCTOR)).toBe(
      Profession.MEDICAL,
    );
  });

  it('maps MEDIC to MEDICAL', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.MEDIC)).toBe(
      Profession.MEDICAL,
    );
  });

  it('maps ADMIN_COMMAND to ADMINISTRATOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ADMIN_COMMAND)).toBe(
      Profession.ADMINISTRATOR,
    );
  });

  it('maps ADMIN_LOGISTICS to ADMINISTRATOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ADMIN_LOGISTICS)).toBe(
      Profession.ADMINISTRATOR,
    );
  });

  it('maps ADMIN_TRANSPORT to ADMINISTRATOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ADMIN_TRANSPORT)).toBe(
      Profession.ADMINISTRATOR,
    );
  });

  it('maps ADMIN_HR to ADMINISTRATOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ADMIN_HR)).toBe(
      Profession.ADMINISTRATOR,
    );
  });

  it('maps ADMIN (legacy) to ADMINISTRATOR', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.ADMIN)).toBe(
      Profession.ADMINISTRATOR,
    );
  });

  it('maps DEPENDENT to CIVILIAN', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.DEPENDENT)).toBe(
      Profession.CIVILIAN,
    );
  });

  it('maps CIVILIAN_OTHER to CIVILIAN', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.CIVILIAN_OTHER)).toBe(
      Profession.CIVILIAN,
    );
  });

  it('maps SUPPORT to CIVILIAN', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.SUPPORT)).toBe(
      Profession.CIVILIAN,
    );
  });

  it('maps UNASSIGNED to CIVILIAN', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.UNASSIGNED)).toBe(
      Profession.CIVILIAN,
    );
  });

  it('maps MERCHANT to CIVILIAN', () => {
    expect(mapRoleToProfession(CampaignPersonnelRole.MERCHANT)).toBe(
      Profession.CIVILIAN,
    );
  });
});

// =============================================================================
// getRankName
// =============================================================================

describe('getRankName', () => {
  it('returns profession-specific name for PILOT at rank 1', () => {
    const entry = makeEntry({
      rankIndex: 1,
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('Private');
  });

  it('returns aerospace-specific name for AEROSPACE_PILOT at rank 1', () => {
    const entry = makeEntry({
      rankIndex: 1,
      primaryRole: CampaignPersonnelRole.AEROSPACE_PILOT,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('Airman');
  });

  it('returns tech-specific name for TECH at rank 1', () => {
    const entry = makeEntry({
      rankIndex: 1,
      primaryRole: CampaignPersonnelRole.TECH,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('Tech');
  });

  it('falls back to mekwarrior name when profession name is missing', () => {
    const entry = makeEntry({
      rankIndex: 5,
      primaryRole: CampaignPersonnelRole.AEROSPACE_PILOT,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('Sergeant');
  });

  it('returns None for empty rank (no names defined)', () => {
    const entry = makeEntry({
      rankIndex: 10,
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('None');
  });

  it('returns officer rank name at index 31', () => {
    const entry = makeEntry({
      rankIndex: 31,
      primaryRole: CampaignPersonnelRole.PILOT,
    });
    expect(getRankName(entry, mockRankSystem)).toBe('Lieutenant');
  });
});

// =============================================================================
// getRankNameByIndex
// =============================================================================

describe('getRankNameByIndex', () => {
  it('returns profession-specific name by index and role', () => {
    expect(
      getRankNameByIndex(
        1,
        CampaignPersonnelRole.AEROSPACE_PILOT,
        mockRankSystem,
      ),
    ).toBe('Airman');
  });

  it('falls back to mekwarrior name when profession name is missing', () => {
    expect(
      getRankNameByIndex(5, CampaignPersonnelRole.DOCTOR, mockRankSystem),
    ).toBe('Sergeant');
  });

  it('returns None for empty rank slot', () => {
    expect(
      getRankNameByIndex(10, CampaignPersonnelRole.PILOT, mockRankSystem),
    ).toBe('None');
  });

  it('returns correct name at officer rank', () => {
    expect(
      getRankNameByIndex(40, CampaignPersonnelRole.PILOT, mockRankSystem),
    ).toBe('Colonel');
  });
});

// =============================================================================
// isOfficer
// =============================================================================

describe('isOfficer', () => {
  it('returns false for enlisted rank (index 0)', () => {
    const entry = makeEntry({ rankIndex: 0 });
    expect(isOfficer(entry, mockRankSystem)).toBe(false);
  });

  it('returns false for rank just below officer cut (index 30)', () => {
    const entry = makeEntry({ rankIndex: 30 });
    expect(isOfficer(entry, mockRankSystem)).toBe(false);
  });

  it('returns true at exactly officer cut (index 31)', () => {
    const entry = makeEntry({ rankIndex: 31 });
    expect(isOfficer(entry, mockRankSystem)).toBe(true);
  });

  it('returns true for rank above officer cut (index 40)', () => {
    const entry = makeEntry({ rankIndex: 40 });
    expect(isOfficer(entry, mockRankSystem)).toBe(true);
  });
});

// =============================================================================
// isOfficerByIndex
// =============================================================================

describe('isOfficerByIndex', () => {
  it('returns false for index 0', () => {
    expect(isOfficerByIndex(0, mockRankSystem)).toBe(false);
  });

  it('returns false for index 30', () => {
    expect(isOfficerByIndex(30, mockRankSystem)).toBe(false);
  });

  it('returns true for index 31', () => {
    expect(isOfficerByIndex(31, mockRankSystem)).toBe(true);
  });

  it('returns true for index 50', () => {
    expect(isOfficerByIndex(50, mockRankSystem)).toBe(true);
  });
});

// =============================================================================
// rankChange
// =============================================================================

describe('namedRankIndexes', () => {
  it('lists the ranks with a name for the profession or a MekWarrior one', () => {
    expect(
      namedRankIndexes(CampaignPersonnelRole.DOCTOR, mockRankSystem),
    ).toEqual([0, 1, 5, 31, 40]);
  });
});

describe('rankChange', () => {
  const date = new Date('3025-06-15');
  const change = (
    overrides: Partial<ICampaignRosterEntry>,
    rankIndex: number,
  ) => rankChange(makeEntry(overrides), rankIndex, date, mockRankSystem);

  it('dates a promotion, straight to any named rank', () => {
    expect(change({ rankIndex: 0 }, 31)).toEqual({
      rankIndex: 31,
      lastPromotionDate: date,
    });
  });

  it('leaves the promotion date alone on a demotion', () => {
    expect(change({ rankIndex: 5 }, 0)).toEqual({ rankIndex: 0 });
  });

  it.each([5, 10, -1, 51, 1.5])('refuses rank %s', (rankIndex) => {
    expect(typeof change({ rankIndex: 5 }, rankIndex)).toBe('string');
  });

  it.each([
    CampaignPilotStatus.KIA,
    CampaignPilotStatus.Retired,
    CampaignPilotStatus.Deserted,
  ])('refuses someone who is %s', (status) => {
    expect(typeof change({ status }, 1)).toBe('string');
  });
});

// =============================================================================
// getTimeInRank
// =============================================================================

describe('getTimeInRank', () => {
  it('calculates days for short duration', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-06-01') });
    const result = getTimeInRank(entry, '3025-06-15');

    expect(result.days).toBe(14);
    expect(result.months).toBe(0);
    expect(result.years).toBe(0);
    expect(result.display).toBe('14 days');
  });

  it('calculates months and days', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-01-15') });
    const result = getTimeInRank(entry, '3025-04-15');

    expect(result.months).toBe(3);
    expect(result.years).toBe(0);
    expect(result.display).toBe('3 months, 0 days');
  });

  it('calculates years and months', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3023-06-01') });
    const result = getTimeInRank(entry, '3025-09-01');

    expect(result.years).toBe(2);
    expect(result.months).toBe(3);
    expect(result.display).toBe('2 years, 3 months');
  });

  it('falls back to hireDate when lastPromotionDate is undefined', () => {
    // No lastPromotionDate — hireDate is the fallback (mirrors old recruitmentDate)
    const entry = makeEntry({
      hireDate: new Date('3025-01-01'),
      lastPromotionDate: undefined,
    });
    const result = getTimeInRank(entry, '3025-01-11');

    expect(result.days).toBe(10);
    expect(result.display).toBe('10 days');
  });

  it('handles exactly 1 year', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3024-06-01') });
    const result = getTimeInRank(entry, '3025-06-01');

    expect(result.years).toBe(1);
    expect(result.months).toBe(0);
    expect(result.display).toBe('1 year, 0 months');
  });

  it('handles exactly 1 day', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-06-01') });
    const result = getTimeInRank(entry, '3025-06-02');

    expect(result.days).toBe(1);
    expect(result.display).toBe('1 day');
  });

  it('handles 0 days (same date)', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-06-01') });
    const result = getTimeInRank(entry, '3025-06-01');

    expect(result.days).toBe(0);
    expect(result.display).toBe('0 days');
  });

  it('handles exactly 1 month', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-06-01') });
    const result = getTimeInRank(entry, '3025-07-01');

    expect(result.months).toBe(1);
    expect(result.years).toBe(0);
    expect(result.display).toBe('1 month, 0 days');
  });

  it('uses hireDate when never promoted, days included', () => {
    const entry = makeEntry({
      hireDate: new Date('3025-01-01'),
      lastPromotionDate: undefined,
    });
    const result = getTimeInRank(entry, '3025-01-11');

    expect(result.days).toBe(10);
  });
});

// A month shorter than the start day is counted from its last day.
describe('getTimeInRank across month ends', () => {
  it.each([
    ['3025-01-31', '3025-03-01', '1 month, 1 day'],
    ['3025-01-29', '3025-03-01', '1 month, 1 day'],
    ['3025-01-31', '3025-03-30', '1 month, 30 days'],
    // 3024 is a leap year, so its February has a 29th.
    ['3024-01-31', '3024-03-01', '1 month, 1 day'],
    ['3024-01-30', '3024-03-30', '2 months, 0 days'],
  ])('%s to %s is %s', (from, to, display) => {
    const entry = makeEntry({ lastPromotionDate: new Date(from) });
    expect(getTimeInRank(entry, to).display).toBe(display);
  });
});

// =============================================================================
// isRecentlyPromoted
// =============================================================================

describe('isRecentlyPromoted', () => {
  it('returns true when promoted within default 6-month threshold', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-04-01') });
    expect(isRecentlyPromoted(entry, '3025-06-15')).toBe(true);
  });

  it('returns false when promoted more than 6 months ago', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3024-01-01') });
    expect(isRecentlyPromoted(entry, '3025-06-15')).toBe(false);
  });

  it('returns false when lastPromotionDate is undefined', () => {
    const entry = makeEntry({ lastPromotionDate: undefined });
    expect(isRecentlyPromoted(entry, '3025-06-15')).toBe(false);
  });

  it('respects custom monthsThreshold', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-04-01') });
    expect(isRecentlyPromoted(entry, '3025-06-15', 3)).toBe(true);
  });

  it('returns false when outside custom threshold', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-01-01') });
    expect(isRecentlyPromoted(entry, '3025-06-15', 3)).toBe(false);
  });

  it('returns true at exactly the threshold boundary', () => {
    const entry = makeEntry({ lastPromotionDate: new Date('3025-01-15') });
    expect(isRecentlyPromoted(entry, '3025-07-15', 6)).toBe(true);
  });
});
