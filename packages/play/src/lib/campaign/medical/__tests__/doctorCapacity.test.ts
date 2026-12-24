import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import {
  assignDoctors,
  getDoctorCapacity,
  surgeonFor,
  surgeryRefusal,
} from '../doctorCapacity';

const options = createDefaultCampaignOptions();
const NOBODY = new Map();

function person(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date(0),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

const doctor = (id: string, overrides: Partial<ICampaignRosterEntry> = {}) =>
  person(id, {
    primaryRole: CampaignPersonnelRole.DOCTOR,
    experienceLevel: MarketExperienceLevel.REGULAR,
    ...overrides,
  });

const patient = (id: string, overrides: Partial<ICampaignRosterEntry> = {}) =>
  person(id, {
    status: CampaignPilotStatus.Wounded,
    wounds: 1,
    recoveryTime: 7,
    ...overrides,
  });

const doctorsOf = (
  entries: readonly ICampaignRosterEntry[],
  maxPatientsPerDoctor = 25,
) =>
  Object.fromEntries(
    Array.from(
      assignDoctors(entries, NOBODY, { ...options, maxPatientsPerDoctor }),
      ([id, { pilotId }]) => [id, pilotId],
    ),
  );

describe('how many patients a doctor can treat', () => {
  it.each([
    [MarketExperienceLevel.GREEN, 20],
    [MarketExperienceLevel.REGULAR, 25],
    [MarketExperienceLevel.VETERAN, 30],
    [MarketExperienceLevel.ELITE, 35],
    [undefined, 25],
  ])('a %s doctor has %d beds with administration on', (level, beds) => {
    const entry = doctor('d', { experienceLevel: level });
    expect(
      getDoctorCapacity(entry, { ...options, doctorsUseAdministration: true }),
    ).toBe(beds);
    expect(getDoctorCapacity(entry, options)).toBe(25);
  });
});

describe('who treats whom', () => {
  it('spreads patients over the doctors, the more skilled one first', () => {
    const entries = [
      doctor('regular'),
      doctor('elite', { experienceLevel: MarketExperienceLevel.ELITE }),
      patient('p1'),
      patient('p2'),
      patient('p3'),
    ];
    expect(doctorsOf(entries)).toEqual({
      p1: 'elite',
      p2: 'regular',
      p3: 'elite',
    });
  });

  it("puts the player's choice first and leaves the rest without a bed", () => {
    const entries = [
      doctor('a'),
      patient('p1'),
      patient('p2', { assignedDoctorId: 'a' }),
    ];
    expect(doctorsOf(entries, 1)).toEqual({ p2: 'a' });
  });

  it('never uses a wounded, dead or departed doctor, nor treats the healthy', () => {
    const entries = [
      doctor('hurt', { status: CampaignPilotStatus.Wounded, recoveryTime: 7 }),
      doctor('dead', { status: CampaignPilotStatus.KIA }),
      doctor('gone', { status: CampaignPilotStatus.Retired }),
      patient('p1', { assignedDoctorId: 'hurt' }),
      person('fit'),
    ];
    expect(doctorsOf(entries)).toEqual({});
    expect(doctorsOf([...entries, doctor('d')])).toEqual({
      hurt: 'd',
      p1: 'd',
    });
  });

  it('counts a second job as a doctor', () => {
    const pilot = person('p', { secondaryRole: CampaignPersonnelRole.DOCTOR });
    expect(doctorsOf([pilot, patient('p1')])).toEqual({ p1: 'p' });
  });
});

describe('surgery', () => {
  const broken = {
    id: 'arm',
    type: 'Broken Arm',
    location: 'Left Arm',
    severity: 1,
    daysToHeal: 0,
    permanent: true,
    acquired: new Date(0),
  };
  const maimed = person('p', { injuries: [broken] });

  it('goes to the chosen doctor, or else the most skilled', () => {
    const elite = doctor('elite', {
      experienceLevel: MarketExperienceLevel.ELITE,
    });
    const staff = [doctor('regular'), elite];
    expect(surgeonFor(maimed, staff, NOBODY)?.pilotId).toBe('elite');
    const choice = { ...maimed, assignedDoctorId: 'regular' };
    expect(surgeonFor(choice, staff, NOBODY)?.pilotId).toBe('regular');
    expect(surgeonFor({ ...elite }, [elite], NOBODY)).toBeUndefined();
  });

  it('says why it cannot be ordered', () => {
    const refusal = (entry: ICampaignRosterEntry, staff = [doctor('d')]) =>
      surgeryRefusal(entry, 'arm', staff, NOBODY);
    expect(refusal(maimed)).toBeUndefined();
    expect(refusal(maimed, [])).toMatch(/hire a doctor/i);
    expect(
      refusal({ ...maimed, injuries: [{ ...broken, permanent: false }] }),
    ).toMatch(/permanent/);
    expect(
      refusal({ ...maimed, injuries: [{ ...broken, hasProsthetic: true }] }),
    ).toMatch(/already/);
  });
});
