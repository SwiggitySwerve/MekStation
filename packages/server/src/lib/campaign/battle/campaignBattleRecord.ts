import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';

/**
 * Storage integrity and exact state reconstruction. recoverCampaignBattle
 * adds the opening, deployment and command checks a continuation needs.
 */
import { eventStorageCopy } from '@/lib/events/replay/eventValues';
import { recoverBattleDice } from '@/simulation/core/recoverBattleDice';
import { GameEventType, type IGameEvent } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { itemAt } from '@/utils/indexed';

export interface ICampaignBattleSave {
  readonly deployment: ICampaignBattle['deployment'];
  readonly events: readonly IGameEvent[];
  readonly commands: ICampaignBattle['commands'];
  readonly digest: string;
}

/** Source-private record. The hash detects storage damage and never grants access. */
export function saveCampaignBattle(
  battle: ICampaignBattle,
): ICampaignBattleSave {
  const body = eventStorageCopy({
    deployment: battle.deployment,
    events: battle.session.events,
    commands: battle.commands,
  });
  return { ...body, digest: hashState(body) };
}

/** @internal Recompute the digest and the dice position from the stored bytes. */
export function readCampaignBattleRecord(
  saved: ICampaignBattleSave,
): ICampaignBattle {
  const { digest, ...body } = eventStorageCopy(saved);
  const { events, commands, deployment } = body;
  if (
    digest !== hashState(body) ||
    events.length < 2 ||
    itemAt(events, 1).type !== GameEventType.GameStarted
  )
    throw new Error('Invalid campaign battle record');
  const id = itemAt(events, 0).gameId;
  if (
    events.some(
      (event, index) =>
        event.sequence !== index ||
        event.gameId !== id ||
        event.id !== id + ':' + index,
    )
  )
    throw new Error('Invalid campaign battle sequence');
  const session = hydrateGameSessionFromEvents(id, events);
  const diceState = recoverBattleDice(session, commands).snapshot();
  return { session, deployment, commands, diceState };
}
