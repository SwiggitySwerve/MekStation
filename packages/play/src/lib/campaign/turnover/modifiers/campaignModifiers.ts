import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import {
  administrationSkill,
  isAdministrator,
} from '@/lib/campaign/personnel/supportSkills';
import { capturingForce } from '@/lib/campaign/prisoners/fate';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  hasContractStarted,
  isContractInert,
} from '@/types/campaign/ContractLifecycleRules';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums';
import {
  CampaignPersonnelRole,
  isCivilianRole,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import { isContract } from '@/types/campaign/Mission';

const DEFAULT_BASE_TARGET = 3;

export function getBaseTargetModifier(campaign: ICampaign): number {
  return campaign.options.turnoverFixedTargetNumber ?? DEFAULT_BASE_TARGET;
}

export function getMissionStatusModifier(campaign: ICampaign): number {
  const missions = Array.from(campaign.missions.values());

  const completedMissions = missions.filter(
    (m) =>
      m.status === MissionStatus.SUCCESS ||
      m.status === MissionStatus.FAILED ||
      m.status === MissionStatus.BREACH,
  );

  const lastMission = completedMissions[completedMissions.length - 1];
  if (!lastMission) return 0;

  switch (lastMission.status) {
    case MissionStatus.SUCCESS:
      return -1;
    case MissionStatus.FAILED:
      return 1;
    case MissionStatus.BREACH:
      return 2;
    default:
      return 0;
  }
}

/** People one level of administration skill looks after: MekHQ HR_CAPACITY. */
const PEOPLE_PER_SKILL_LEVEL = 10;
const NO_ADMINISTRATOR = 10;

/** Civilians count for a tenth and assistants only with a second job. */
function officeWork({ primaryRole, secondaryRole }: ICampaignRosterEntry) {
  if (isCivilianRole(primaryRole)) return 0.1;
  const assistant =
    primaryRole === CampaignPersonnelRole.ASTECH ||
    primaryRole === CampaignPersonnelRole.MEDIC;
  return assistant && !secondaryRole ? 0 : 1;
}

/**
 * One for every time the people outnumber those the office can look after, and
 * ten without an office. MekHQ `getHRStrainModifier` (e7adc2c).
 */
export function getOfficeModifier(
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
): number {
  if (!campaign.options.useHRStrain) return 0;
  const skill = roster
    .filter((entry) => isAdministrator(entry) && isRosterPilotDeployable(entry))
    .reduce((sum, entry) => sum + administrationSkill(entry), 0);
  if (skill === 0) return NO_ADMINISTRATOR;
  const people = roster
    .filter(isRosterPilotSalaryEligible)
    .reduce((sum, entry) => sum + officeWork(entry), 0);
  return Math.floor(Math.round(people) / (PEOPLE_PER_SKILL_LEVEL * skill));
}

/** Each full tenth of the profits above the usual 20 percent keeps people. */
export function getSharesModifier({ options }: ICampaign): number {
  if (!options.useShareSystem) return 0;
  const tenths = Math.floor((options.sharesPercent ?? 20) / 10);
  return tenths > 2 ? 2 - tenths : 0;
}

const GUARD_DUTY: ReadonlySet<unknown> = new Set([
  AtBContractType.GARRISON_DUTY,
  AtBContractType.CADRE_DUTY,
  AtBContractType.SECURITY_DUTY,
  AtBContractType.RIOT_DUTY,
]);

/** Nobody walks away easily in the middle of a contract in enemy country. */
export function getHostileTerritoryModifier({
  missions,
  currentDate,
}: ICampaign): number {
  return Array.from(missions.values()).some(
    (mission) =>
      mission.status === MissionStatus.ACTIVE &&
      isContract(mission) &&
      !isContractInert(mission) &&
      hasContractStarted(mission, currentDate) &&
      !GUARD_DUTY.has(mission.atbContractType),
  )
    ? -2
    : 0;
}

export function getPirateModifier(campaign: ICampaign): number {
  return capturingForce(campaign) === CampaignType.PIRATE ? 1 : 0;
}
