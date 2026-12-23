/**
 * The roster entry a hired applicant becomes. The local hire and the shared
 * campaign's server command both enroll the recruit through here.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { hiredPilotId } from './offerLifecycle';

/**
 * `statblockData` keeps the skills of the offer until the pilot records have
 * the recruit (`campaignPilotRecords.ts`). Support staff have none: their
 * skills follow from the experience level (`supportSkills.ts`).
 */
export function recruitRosterEntry(
  offer: Pick<
    IPersonnelMarketOffer,
    'id' | 'name' | 'role' | 'skills' | 'experienceLevel'
  >,
  hireDate: Date,
): ICampaignRosterEntry {
  const { gunnery, piloting } = offer.skills;
  return {
    pilotId: hiredPilotId(offer.id),
    pilotName: offer.name,
    ...(gunnery !== undefined && piloting !== undefined
      ? { statblockData: { name: offer.name, gunnery, piloting } }
      : {}),
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate,
    primaryRole: offer.role,
    experienceLevel: offer.experienceLevel,
    rankIndex: 0,
  };
}
