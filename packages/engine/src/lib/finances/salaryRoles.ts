/**
 * What a month of each role's work is paid before experience and rank.
 *
 * A campaign without the salary options pays the old table
 * (BASE_MONTHLY_SALARY through ROLE_SALARY_MAPPING). A campaign with them pays
 * the amount set for the role's group (PAY_ROLE_OF).
 *
 * @module lib/finances/salaryRoles
 */

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { PayRole } from '@/types/campaign/options/payRoles';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/** Months of salary a recruit costs (MekHQ e7adc2c6f RecruitmentCosts.java:42). */
export const RECRUIT_SALARY_MONTHS = 2;

/** The base monthly salary of a role that has no entry of its own. */
const UNASSIGNED_MONTHLY_SALARY = 400;

/**
 * Base monthly salary in C-bills for each canonical campaign role.
 *
 * Maps the 10 core CampaignPersonnelRole values used in salary calculation.
 * Roles not in this table (e.g., LAM_PILOT, VESSEL_CREW) are mapped
 * to their closest canonical role via ROLE_SALARY_MAPPING.
 */
export const BASE_MONTHLY_SALARY: Record<string, number> = {
  [CampaignPersonnelRole.PILOT]: 1500,
  [CampaignPersonnelRole.AEROSPACE_PILOT]: 1800,
  [CampaignPersonnelRole.VEHICLE_DRIVER]: 1200,
  [CampaignPersonnelRole.TECH]: 1000,
  [CampaignPersonnelRole.DOCTOR]: 2000,
  [CampaignPersonnelRole.ADMIN]: 800,
  [CampaignPersonnelRole.MEDIC]: 900,
  [CampaignPersonnelRole.SUPPORT]: 600,
  [CampaignPersonnelRole.SOLDIER]: 1000,
  [CampaignPersonnelRole.UNASSIGNED]: UNASSIGNED_MONTHLY_SALARY,
};

/**
 * Maps all CampaignPersonnelRole values to one of the 10 canonical salary roles.
 * Roles already in BASE_MONTHLY_SALARY map to themselves.
 */
export const ROLE_SALARY_MAPPING: Record<
  CampaignPersonnelRole,
  CampaignPersonnelRole
> = {
  // Combat roles → closest canonical
  [CampaignPersonnelRole.PILOT]: CampaignPersonnelRole.PILOT,
  [CampaignPersonnelRole.LAM_PILOT]: CampaignPersonnelRole.AEROSPACE_PILOT,
  [CampaignPersonnelRole.AEROSPACE_PILOT]:
    CampaignPersonnelRole.AEROSPACE_PILOT,
  [CampaignPersonnelRole.VEHICLE_DRIVER]: CampaignPersonnelRole.VEHICLE_DRIVER,
  [CampaignPersonnelRole.VEHICLE_CREW_NAVAL]:
    CampaignPersonnelRole.VEHICLE_DRIVER,
  [CampaignPersonnelRole.VEHICLE_CREW_VTOL]:
    CampaignPersonnelRole.VEHICLE_DRIVER,
  [CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT]:
    CampaignPersonnelRole.AEROSPACE_PILOT,
  [CampaignPersonnelRole.PROTOMEK_PILOT]: CampaignPersonnelRole.PILOT,
  [CampaignPersonnelRole.BATTLE_ARMOUR]: CampaignPersonnelRole.SOLDIER,
  [CampaignPersonnelRole.SOLDIER]: CampaignPersonnelRole.SOLDIER,
  [CampaignPersonnelRole.VESSEL_PILOT]: CampaignPersonnelRole.AEROSPACE_PILOT,
  [CampaignPersonnelRole.VESSEL_GUNNER]: CampaignPersonnelRole.SOLDIER,
  [CampaignPersonnelRole.VESSEL_CREW]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.VESSEL_NAVIGATOR]:
    CampaignPersonnelRole.AEROSPACE_PILOT,

  // Support roles → closest canonical
  [CampaignPersonnelRole.TECH]: CampaignPersonnelRole.TECH,
  [CampaignPersonnelRole.MEK_TECH]: CampaignPersonnelRole.TECH,
  [CampaignPersonnelRole.MECHANIC]: CampaignPersonnelRole.TECH,
  [CampaignPersonnelRole.AERO_TEK]: CampaignPersonnelRole.TECH,
  [CampaignPersonnelRole.BA_TECH]: CampaignPersonnelRole.TECH,
  [CampaignPersonnelRole.ASTECH]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.DOCTOR]: CampaignPersonnelRole.DOCTOR,
  [CampaignPersonnelRole.MEDIC]: CampaignPersonnelRole.MEDIC,
  [CampaignPersonnelRole.ADMIN_COMMAND]: CampaignPersonnelRole.ADMIN,
  [CampaignPersonnelRole.ADMIN_LOGISTICS]: CampaignPersonnelRole.ADMIN,
  [CampaignPersonnelRole.ADMIN_TRANSPORT]: CampaignPersonnelRole.ADMIN,
  [CampaignPersonnelRole.ADMIN_HR]: CampaignPersonnelRole.ADMIN,

  // Civilian roles → SUPPORT or UNASSIGNED
  [CampaignPersonnelRole.DEPENDENT]: CampaignPersonnelRole.UNASSIGNED,
  [CampaignPersonnelRole.CIVILIAN_OTHER]: CampaignPersonnelRole.UNASSIGNED,
  [CampaignPersonnelRole.MERCHANT]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.TEACHER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.LAWYER]: CampaignPersonnelRole.ADMIN,
  [CampaignPersonnelRole.MUSICIAN]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.CHEF]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.BARTENDER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.FIREFIGHTER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.FARMER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.MINER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.FACTORY_WORKER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.COURIER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.GAMBLER]: CampaignPersonnelRole.UNASSIGNED,
  [CampaignPersonnelRole.HISTORIAN]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.PAINTER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.RELIGIOUS_LEADER]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.PSYCHOLOGIST]: CampaignPersonnelRole.DOCTOR,
  [CampaignPersonnelRole.NOBLE]: CampaignPersonnelRole.ADMIN,

  // Legacy roles
  [CampaignPersonnelRole.ADMIN]: CampaignPersonnelRole.ADMIN,
  [CampaignPersonnelRole.SUPPORT]: CampaignPersonnelRole.SUPPORT,
  [CampaignPersonnelRole.UNASSIGNED]: CampaignPersonnelRole.UNASSIGNED,
};

/**
 * The salary group of each role; null has no salary of its own, as MekHQ's
 * role NONE (CampaignOptions.java:175, e7adc2c). Every other pairing follows
 * the role defaults at CampaignOptions.java:149-174.
 */
export const PAY_ROLE_OF: Record<CampaignPersonnelRole, PayRole | null> = {
  [CampaignPersonnelRole.PILOT]: 'MekPilot',
  [CampaignPersonnelRole.LAM_PILOT]: 'LamPilot',
  [CampaignPersonnelRole.AEROSPACE_PILOT]: 'AeroPilot',
  [CampaignPersonnelRole.VEHICLE_DRIVER]: 'VehicleCrew',
  [CampaignPersonnelRole.VEHICLE_CREW_NAVAL]: 'VehicleCrew',
  [CampaignPersonnelRole.VEHICLE_CREW_VTOL]: 'VehicleCrew',
  [CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT]: 'VehicleCrew',
  [CampaignPersonnelRole.PROTOMEK_PILOT]: 'ProtoPilot',
  [CampaignPersonnelRole.BATTLE_ARMOUR]: 'BattleArmor',
  [CampaignPersonnelRole.SOLDIER]: 'Soldier',
  [CampaignPersonnelRole.VESSEL_PILOT]: 'VesselCrew',
  [CampaignPersonnelRole.VESSEL_GUNNER]: 'VesselCrew',
  [CampaignPersonnelRole.VESSEL_CREW]: 'VesselCrew',
  [CampaignPersonnelRole.VESSEL_NAVIGATOR]: 'VesselCrew',
  [CampaignPersonnelRole.TECH]: 'Technician',
  [CampaignPersonnelRole.MEK_TECH]: 'Technician',
  [CampaignPersonnelRole.MECHANIC]: 'Technician',
  [CampaignPersonnelRole.AERO_TEK]: 'Technician',
  [CampaignPersonnelRole.BA_TECH]: 'Technician',
  [CampaignPersonnelRole.ASTECH]: 'AsTech',
  [CampaignPersonnelRole.DOCTOR]: 'Doctor',
  [CampaignPersonnelRole.MEDIC]: 'Medic',
  [CampaignPersonnelRole.ADMIN_COMMAND]: 'Administrator',
  [CampaignPersonnelRole.ADMIN_LOGISTICS]: 'Administrator',
  [CampaignPersonnelRole.ADMIN_TRANSPORT]: 'Administrator',
  [CampaignPersonnelRole.ADMIN_HR]: 'Administrator',
  [CampaignPersonnelRole.ADMIN]: 'Administrator',
  [CampaignPersonnelRole.NOBLE]: 'Noble',
  [CampaignPersonnelRole.DEPENDENT]: 'Dependent',
  [CampaignPersonnelRole.CIVILIAN_OTHER]: 'Other',
  [CampaignPersonnelRole.MERCHANT]: 'Other',
  [CampaignPersonnelRole.TEACHER]: 'Other',
  [CampaignPersonnelRole.LAWYER]: 'Other',
  [CampaignPersonnelRole.MUSICIAN]: 'Other',
  [CampaignPersonnelRole.CHEF]: 'Other',
  [CampaignPersonnelRole.BARTENDER]: 'Other',
  [CampaignPersonnelRole.FIREFIGHTER]: 'Other',
  [CampaignPersonnelRole.FARMER]: 'Other',
  [CampaignPersonnelRole.MINER]: 'Other',
  [CampaignPersonnelRole.FACTORY_WORKER]: 'Other',
  [CampaignPersonnelRole.COURIER]: 'Other',
  [CampaignPersonnelRole.GAMBLER]: 'Other',
  [CampaignPersonnelRole.HISTORIAN]: 'Other',
  [CampaignPersonnelRole.PAINTER]: 'Other',
  [CampaignPersonnelRole.RELIGIOUS_LEADER]: 'Other',
  [CampaignPersonnelRole.PSYCHOLOGIST]: 'Other',
  [CampaignPersonnelRole.SUPPORT]: 'Other',
  [CampaignPersonnelRole.UNASSIGNED]: null,
};

/** The salary of each group of roles, as the campaign's options hold it. */
export type RoleSalaries = Pick<ICampaignOptions, `baseSalary${PayRole}`>;

/**
 * Base monthly salary of a role in C-bills: the campaign's amount for its
 * group, else the old table. A role without a group is paid nothing once the
 * campaign sets the salary of everyone else, else the old amount.
 */
export function getBaseSalaryForRole(
  role: CampaignPersonnelRole,
  salaries: RoleSalaries = {},
): number {
  const group = PAY_ROLE_OF[role];
  if (group === null && salaries.baseSalaryOther !== undefined) return 0;
  const set = group ? salaries[`baseSalary${group}`] : undefined;
  return (
    set ??
    BASE_MONTHLY_SALARY[ROLE_SALARY_MAPPING[role]] ??
    UNASSIGNED_MONTHLY_SALARY
  );
}
