/**
 * @module campaign/ranks/rankPay
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRankSystem } from '@/types/campaign/ranks/rankTypes';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotPaid } from '@/lib/campaign/personnel/statusRules';
import { experienceRank } from '@/lib/campaign/personnel/supportSkills';
import { namedRankIndexes } from '@/lib/campaign/ranks/rankService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/**
 * If the rank is undefined or has a payMultiplier <= 0, returns 1.0.
 *
 * The rank is on the roster entry, so support staff are paid by it too.
 */
export function getRankPayMultiplier(
  entry: ICampaignRosterEntry,
  rankSystem: IRankSystem,
): number {
  const rank = rankSystem.ranks[entry.rankIndex];

  if (!rank || rank.payMultiplier <= 0) {
    return 1.0;
  }

  return rank.payMultiplier;
}

/**
 * Profit shares one person holds: 1, plus 1 for a founder, plus experience
 * above Regular (Green takes one away), plus one for each named officer rank
 * from the officer cut up to theirs. Only those still serving hold any; the
 * missing, those on leave and bondsmen do not. Without sharesForAll only those with a 'Mech
 * pilot job hold any, officer or not. MekHQ `Person.java:9314` (e7adc2c),
 * without its share for bringing a machine of one's own.
 */
export function getNumShares(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  rankSystem: IRankSystem,
  sharesForAll: boolean = true,
): number {
  if (
    !isRosterPilotPaid(entry) ||
    entry.status === CampaignPilotStatus.MIA ||
    entry.status === CampaignPilotStatus.OnLeave
  ) {
    return 0;
  }
  // Person.java:9317, hasRole(MEKWARRIOR): the first or the second job.
  const mekPilot = [entry.primaryRole, entry.secondaryRole].includes(
    CampaignPersonnelRole.PILOT,
  );
  if (!sharesForAll && !mekPilot) return 0;
  const officerRanks = namedRankIndexes(entry.primaryRole, rankSystem).filter(
    (index) => index >= rankSystem.officerCut && index <= entry.rankIndex,
  );
  return (
    1 +
    (entry.isFounder ? 1 : 0) +
    Math.max(-1, experienceRank(entry, pilot) - 2) +
    officerRanks.length
  );
}
