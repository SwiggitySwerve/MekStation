/** The player promoting or demoting one person on the campaign roster. */
import { rankChange } from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';

import type { ICommandActionResult } from './campaignCommandActions';

import { changePerson } from './campaignPersonnelActions';

/** Give someone another rank of the campaign's rank system. */
export function changeRank(
  pilotId: string,
  rankIndex: number,
): ICommandActionResult {
  return changePerson(pilotId, (entry, { campaign }) =>
    rankChange(
      entry,
      rankIndex,
      campaign.currentDate,
      campaignRankSystem(campaign.options.rankSystemCode),
    ),
  );
}
