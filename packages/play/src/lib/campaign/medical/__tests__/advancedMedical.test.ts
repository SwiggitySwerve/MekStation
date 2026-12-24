/**
 * The Advanced Medical check: MekHQ's percentile limits by Surgery level
 * (`InjuryUtil.java:78`, `:79`, `:438`, `:658` at e7adc2c).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { advancedMedicalCheck, advancedOdds } from '../advancedMedical';

function person(
  id: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: id,
    pilotName: id,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date(0),
    primaryRole: CampaignPersonnelRole.DOCTOR,
    rankIndex: 0,
    ...overrides,
  };
}

const injury = (daysToHeal: number): IInjury => ({
  id: 'arm',
  type: 'Broken Arm',
  location: 'Left Arm',
  severity: 1,
  daysToHeal,
  permanent: false,
  acquired: new Date(0),
});

/** A random source whose percentile roll (0 to 99) is `roll`. */
const rolls = (roll: number) => () => (roll + 0.5) / 100;

const check = (
  doctor: ICampaignRosterEntry | null,
  roll: number,
  daysToHeal = 30,
) =>
  advancedMedicalCheck(
    person('patient'),
    injury(daysToHeal),
    doctor,
    rolls(roll),
  );

const { GREEN, REGULAR, VETERAN, ELITE } = MarketExperienceLevel;
const at = (experienceLevel: MarketExperienceLevel) =>
  person('doc', { experienceLevel });

describe('advancedMedicalCheck', () => {
  it.each([
    [GREEN, 40, 97],
    [REGULAR, 20, 89],
    [VETERAN, 12, 84],
    [ELITE, 6, 79],
  ])(
    'a %s doctor errs under %i and excels over %i',
    (level, fumble, critical) => {
      const outcome = (roll: number) => check(at(level), roll).outcome;
      expect(outcome(fumble - 1)).toBe('fumble');
      expect(outcome(fumble)).toBe('treated');
      expect(outcome(critical)).toBe('treated');
      expect(outcome(critical + 1)).toBe('critical_success');
    },
  );

  it('counts a second-job doctor as Green and one with no level as Veteran', () => {
    const second = person('doc', {
      primaryRole: CampaignPersonnelRole.PILOT,
      secondaryRole: CampaignPersonnelRole.DOCTOR,
      experienceLevel: ELITE,
    });
    expect(advancedOdds(second)).toEqual({ mistake: 40, quicker: 2 });
    expect(advancedOdds(person('doc'))).toEqual({ mistake: 12, quicker: 15 });
  });

  it.each([
    [10, 15],
    [30, 36],
  ])('a mistake turns %i days into %i', (from, to) => {
    expect(check(at(REGULAR), 0, from).healingDaysReduced).toBe(from - to);
  });

  it.each([
    [30, 3],
    [5, 1],
  ])('fine work takes a tenth off %i days, rounded up', (from, off) => {
    expect(check(at(REGULAR), 99, from).healingDaysReduced).toBe(off);
  });

  it('leaves the days alone on an ordinary treatment', () => {
    expect(check(at(REGULAR), 50)).toMatchObject({
      system: MedicalSystem.ADVANCED,
      doctorId: 'doc',
      outcome: 'treated',
      healingDaysReduced: 0,
    });
  });

  it('adds a day to an untreated injury on under 30', () => {
    expect(check(null, 29)).toMatchObject({
      outcome: 'worsened',
      healingDaysReduced: -1,
    });
    expect(check(null, 30)).toMatchObject({
      outcome: 'no_change',
      healingDaysReduced: 0,
    });
  });
});
