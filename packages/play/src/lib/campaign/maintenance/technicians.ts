import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { technicianTarget } from '@/lib/campaign/personnel/supportSkills';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/** What the workshop needs on two dice without hired technicians. */
export const WORKSHOP_SKILL = 7;

const TECHNICIANS: readonly CampaignPersonnelRole[] = [
  CampaignPersonnelRole.TECH,
  CampaignPersonnelRole.MEK_TECH,
];

/** The hired technicians on duty: they maintain units and search for parts. */
export function hiredTechnicians(
  roster: readonly ICampaignRosterEntry[],
): ICampaignRosterEntry[] {
  return roster.filter(
    ({ status, primaryRole }) =>
      status === CampaignPilotStatus.Active &&
      primaryRole !== undefined &&
      TECHNICIANS.includes(primaryRole),
  );
}

/** What the best technician on duty needs on two dice, or the workshop. */
export function bestTechnicianTarget(
  roster: readonly ICampaignRosterEntry[],
): number {
  const targets = hiredTechnicians(roster).map(technicianTarget);
  return targets.length > 0 ? Math.min(...targets) : WORKSHOP_SKILL;
}
