import { describe, expect, it } from '@jest/globals';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { PAY_ROLE_OF } from '@/lib/finances/salaryRoles';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel as Level } from '@/types/campaign/markets/marketTypes';
import { PAY_ROLES } from '@/types/campaign/options/payRoles';

import { monthlySalary } from '../salaryService';
import { oldCampaignOptions } from './oldCampaignOptions.test-support';

/** Someone without skills of their own who has earned 500 points (x1 pay). */
const person = (
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry => ({
  pilotId: 'p',
  pilotName: 'P',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 500,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3025-01-01'),
  primaryRole: Role.PILOT,
  rankIndex: 0,
  ...overrides,
});

const pay = (
  options: ICampaignOptions,
  overrides: Partial<ICampaignRosterEntry> = {},
) =>
  monthlySalary(person(overrides), null, {
    ...options,
    useRoleBasedSalaries: true,
  }).amount;

/** What every role was paid before the options: old save, new default. */
const AMOUNTS: Record<Role, readonly [number, number]> = {
  [Role.PILOT]: [1500, 1500],
  [Role.LAM_PILOT]: [1800, 2250],
  [Role.AEROSPACE_PILOT]: [1800, 1500],
  [Role.VEHICLE_DRIVER]: [1200, 900],
  [Role.VEHICLE_CREW_NAVAL]: [1200, 900],
  [Role.VEHICLE_CREW_VTOL]: [1200, 900],
  [Role.CONVENTIONAL_AIRCRAFT_PILOT]: [1800, 900],
  [Role.PROTOMEK_PILOT]: [1500, 960],
  [Role.BATTLE_ARMOUR]: [1000, 960],
  [Role.SOLDIER]: [1000, 750],
  [Role.VESSEL_PILOT]: [1800, 1000],
  [Role.VESSEL_GUNNER]: [1000, 1000],
  [Role.VESSEL_CREW]: [600, 1000],
  [Role.VESSEL_NAVIGATOR]: [1800, 1000],
  [Role.TECH]: [1000, 800],
  [Role.MEK_TECH]: [1000, 800],
  [Role.MECHANIC]: [1000, 800],
  [Role.AERO_TEK]: [1000, 800],
  [Role.BA_TECH]: [1000, 800],
  [Role.ASTECH]: [600, 400],
  [Role.DOCTOR]: [2000, 1500],
  [Role.MEDIC]: [900, 400],
  [Role.ADMIN_COMMAND]: [800, 500],
  [Role.ADMIN_LOGISTICS]: [800, 500],
  [Role.ADMIN_TRANSPORT]: [800, 500],
  [Role.ADMIN_HR]: [800, 500],
  [Role.DEPENDENT]: [400, 50],
  [Role.CIVILIAN_OTHER]: [400, 250],
  [Role.MERCHANT]: [600, 250],
  [Role.TEACHER]: [600, 250],
  [Role.LAWYER]: [800, 250],
  [Role.MUSICIAN]: [600, 250],
  [Role.CHEF]: [600, 250],
  [Role.BARTENDER]: [600, 250],
  [Role.FIREFIGHTER]: [600, 250],
  [Role.FARMER]: [600, 250],
  [Role.MINER]: [600, 250],
  [Role.FACTORY_WORKER]: [600, 250],
  [Role.COURIER]: [600, 250],
  [Role.GAMBLER]: [400, 250],
  [Role.HISTORIAN]: [600, 250],
  [Role.PAINTER]: [600, 250],
  [Role.RELIGIOUS_LEADER]: [600, 250],
  [Role.PSYCHOLOGIST]: [2000, 250],
  [Role.NOBLE]: [800, 2500],
  [Role.ADMIN]: [800, 500],
  [Role.SUPPORT]: [600, 250],
  [Role.UNASSIGNED]: [400, 0],
};
const roles = Object.values(Role);

describe('salary by role', () => {
  it.each(roles)('pays an old save the old amount for %s', (primaryRole) => {
    expect(pay(oldCampaignOptions(), { primaryRole })).toBe(
      AMOUNTS[primaryRole][0],
    );
  });

  it.each(roles)('pays a new campaign for %s', (primaryRole) => {
    expect(
      pay(
        { ...createDefaultCampaignOptions(), salaryExperienceRule: 'earned' },
        { primaryRole },
      ),
    ).toBe(AMOUNTS[primaryRole][1]);
  });

  it.each(PAY_ROLES.map(({ id }) => id))('reads baseSalary%s', (id) => {
    const primaryRole = roles.find((role) => PAY_ROLE_OF[role] === id)!;
    const options = { ...oldCampaignOptions(), [`baseSalary${id}`]: 4321 };
    expect(pay(options, { primaryRole })).toBe(4321);
  });
});

describe('experience that counts for pay', () => {
  const bySkill: ICampaignOptions = {
    ...oldCampaignOptions(),
    salaryExperienceRule: 'skill',
  };
  const levels = [
    [Level.GREEN, 'salaryGreenMultiplier', 0.6],
    [Level.REGULAR, 'salaryRegularMultiplier', 1],
    [Level.VETERAN, 'salaryVeteranMultiplier', 1.6],
    [Level.ELITE, 'salaryEliteMultiplier', 3.2],
  ] as const;

  it.each(levels)('pays a %s person by %s', (experienceLevel, key, times) => {
    const tech = { primaryRole: Role.TECH, experienceLevel };
    expect(pay(bySkill, tech)).toBeCloseTo(1000 * times);
    expect(pay({ ...bySkill, [key]: 7 }, tech)).toBe(7000);
    expect(pay(oldCampaignOptions(), tech)).toBe(1000);
  });

  it('pays a second job as Green work', () => {
    const veteran = {
      primaryRole: Role.TECH,
      secondaryRole: Role.DOCTOR,
      experienceLevel: Level.VETERAN,
    };
    expect(pay(bySkill, veteran)).toBeCloseTo(1000 * 1.6 + 2000 * 0.5 * 0.6);
    expect(pay(oldCampaignOptions(), veteran)).toBe(2000);
  });
});
