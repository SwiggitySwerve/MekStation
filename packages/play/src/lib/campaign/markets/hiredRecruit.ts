/**
 * The roster entry a hired applicant becomes. The local hire and the shared
 * campaign's server command both enroll the recruit through here.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import { hiredPilotId } from './offerLifecycle';

/**
 * Three dice, and one more for a Green recruit: MekHQ
 * `DefaultPersonnelGenerator.java:170` (e7adc2c). Rolled from the offer's id,
 * so the browser and the server enroll the same person.
 */
function rollLoyalty(
  offer: Pick<IPersonnelMarketOffer, 'id' | 'experienceLevel'>,
): number {
  const random = new SeededRandom(identitySeed(`loyalty:${offer.id}`));
  const die = () => Math.floor(random.next() * 6) + 1;
  const green = offer.experienceLevel === MarketExperienceLevel.GREEN;
  return die() + die() + die() + (green ? 1 : 0);
}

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
    loyalty: rollLoyalty(offer),
    rankIndex: 0,
  };
}
