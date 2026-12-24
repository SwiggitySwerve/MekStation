import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
/**
 * The server saves a finished solo campaign battle to the Replay Library
 * itself, from its own stored events. A client's upload of the same battle
 * stays refused (`canPublishEncounter`).
 */
import type { IGameCreatedPayload } from '@/types/gameplay';

import { publishServerReplay } from '@/lib/replay-library/publishServerReplay';
import { GameStatus } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { ICampaignBattle } from './campaignBattle';

import { loadSoloBattle } from './soloEncounter';

/**
 * Does nothing while the battle runs. The library keys entries by match id, so
 * saving again keeps one entry. Never throws: the battle has already finished,
 * and a replay that cannot be written is only logged.
 */
export async function publishSoloReplay(
  access: ISoloCampaignAccess,
  battle: ICampaignBattle,
): Promise<void> {
  if (battle.session.currentState.status !== GameStatus.Completed) return;
  const matchId = battle.session.id;
  try {
    const { session } = loadSoloBattle(access, matchId);
    const opening = itemAt(session.events, 0).payload as IGameCreatedPayload;
    if (!opening.encounterMeta)
      throw new Error('The battle does not record its encounter');
    await publishServerReplay(
      session.events,
      session.currentState,
      opening.encounterMeta,
    );
  } catch (error) {
    logger.error(`[solo-replay] battle ${matchId} was not saved`, error);
  }
}
