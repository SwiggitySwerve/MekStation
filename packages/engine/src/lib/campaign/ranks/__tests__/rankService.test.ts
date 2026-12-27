import { describe, it, expect } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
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
} from '../rankService';
import { makeEntry } from './rankRosterEntry.test-support';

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

describe('mapRoleToProfession', () => {
  it.each([
    [CampaignPersonnelRole.PILOT, Profession.MEKWARRIOR],
    [CampaignPersonnelRole.LAM_PILOT, Profession.MEKWARRIOR],
    [CampaignPersonnelRole.PROTOMEK_PILOT, Profession.MEKWARRIOR],
    [CampaignPersonnelRole.AEROSPACE_PILOT, Profession.AEROSPACE],
    [CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT, Profession.AEROSPACE],
    [CampaignPersonnelRole.VEHICLE_DRIVER, Profession.VEHICLE],
    [CampaignPersonnelRole.VEHICLE_CREW_VTOL, Profession.VEHICLE],
    [CampaignPersonnelRole.VEHICLE_CREW_NAVAL, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_PILOT, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_GUNNER, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_CREW, Profession.NAVAL],
    [CampaignPersonnelRole.VESSEL_NAVIGATOR, Profession.NAVAL],
    [CampaignPersonnelRole.BATTLE_ARMOUR, Profession.INFANTRY],
    [CampaignPersonnelRole.SOLDIER, Profession.INFANTRY],
    [CampaignPersonnelRole.TECH, Profession.TECH],
    [CampaignPersonnelRole.MEK_TECH, Profession.TECH],
    [CampaignPersonnelRole.MECHANIC, Profession.TECH],
    [CampaignPersonnelRole.AERO_TEK, Profession.TECH],
    [CampaignPersonnelRole.BA_TECH, Profession.TECH],
    [CampaignPersonnelRole.ASTECH, Profession.TECH],
    [CampaignPersonnelRole.DOCTOR, Profession.MEDICAL],
    [CampaignPersonnelRole.MEDIC, Profession.MEDICAL],
    [CampaignPersonnelRole.ADMIN_COMMAND, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_LOGISTICS, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_TRANSPORT, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN_HR, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.ADMIN, Profession.ADMINISTRATOR],
    [CampaignPersonnelRole.DEPENDENT, Profession.CIVILIAN],
    [CampaignPersonnelRole.CIVILIAN_OTHER, Profession.CIVILIAN],
    [CampaignPersonnelRole.SUPPORT, Profession.CIVILIAN],
    [CampaignPersonnelRole.UNASSIGNED, Profession.CIVILIAN],
    [CampaignPersonnelRole.MERCHANT, Profession.CIVILIAN],
  ])('maps %s to %s', (role, profession) => {
    expect(mapRoleToProfession(role)).toBe(profession);
  });
});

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
