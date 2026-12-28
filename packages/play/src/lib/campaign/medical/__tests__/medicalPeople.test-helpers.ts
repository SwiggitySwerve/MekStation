import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/** A Monday in the campaign calendar. */
export const MONDAY = new Date('3025-01-03T00:00:00Z');

export function person(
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
    hireDate: MONDAY,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

export const injury = (
  id: string,
  daysToHeal: number,
  extra: Partial<IInjury> = {},
): IInjury => ({
  id,
  type: 'Left Elbow Fracture (Compound)',
  location: 'Left Elbow',
  severity: 1,
  daysToHeal,
  originalDays: 21,
  permanent: false,
  acquired: MONDAY,
  ...extra,
});

/** Ann, wounded once per injury and resting until the longest one heals. */
export const patient = (
  injuries: IInjury[],
  overrides: Partial<ICampaignRosterEntry> = {},
) =>
  person('ann', {
    status: CampaignPilotStatus.Wounded,
    wounds: injuries.length,
    recoveryTime: Math.max(0, ...injuries.map((one) => one.daysToHeal)),
    injuries,
    ...overrides,
  });
