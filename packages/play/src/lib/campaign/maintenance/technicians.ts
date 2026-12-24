import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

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
