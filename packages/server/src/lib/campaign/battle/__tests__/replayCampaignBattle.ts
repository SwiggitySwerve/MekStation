/**
 * Play a battle again from its opening through today's engine. Recovery
 * trusts the record instead, because a rules fix changes what the engine
 * produces, so only tests require a new battle to come out the same twice.
 */
import { hashState } from '@/utils/events/hashUtils';
import { getGameCreatedPayload } from '@/utils/gameplay/eventPayloads';

import {
  createCampaignBattle,
  recoverCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';

/** The same deployment before its first command. */
export function reopenCampaignBattle(
  { session, deployment }: ICampaignBattle,
  sequencedTurns: boolean | undefined = session.currentState.sequencedTurns,
): ICampaignBattle {
  const opening = getGameCreatedPayload(session.events[0]);
  if (!opening) throw new Error('Expected a campaign opening');
  return createCampaignBattle({
    sequencedTurns,
    matchId: session.id,
    startedAt: session.createdAt,
    config: session.config,
    deployment: { ...deployment, gameUnits: session.units },
    encounterMeta: opening.encounterMeta,
    hexTerrain: opening.hexTerrain,
  });
}

export function replayCampaignBattle(battle: ICampaignBattle): ICampaignBattle {
  return battle.commands.reduce(
    (played, { action }) => resolveCampaignAction(played, action),
    reopenCampaignBattle(battle),
  );
}

/** Save, reopen and replay a battle this engine just played. */
export function recoverNewBattle(battle: ICampaignBattle): ICampaignBattle {
  const save = saveCampaignBattle(battle);
  expect(saveCampaignBattle(replayCampaignBattle(battle))).toEqual(save);
  return recoverCampaignBattle(JSON.parse(JSON.stringify(save)));
}

/** The battle as it stood after an accepted command, or at its opening. */
export function rewindCampaignBattle(
  battle: ICampaignBattle,
  through: number,
): ICampaignBattle {
  if (
    through !== 1 &&
    !battle.commands.some((command) => command.through === through)
  )
    throw new Error('Rewind requires an accepted command boundary');
  const body = {
    deployment: battle.deployment,
    events: battle.session.events.slice(0, through + 1),
    commands: battle.commands.filter((command) => command.through <= through),
  };
  return recoverCampaignBattle({ ...body, digest: hashState(body) });
}
