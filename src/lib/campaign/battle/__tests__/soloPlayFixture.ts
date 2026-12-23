/** @spec openspec/specs/campaign-combat-loop/spec.md */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import {
  campaignActivation,
  type CampaignAction,
} from '@/lib/campaign/battle/campaignAction';
import { GameSide } from '@/types/gameplay';
import { getGameCreatedPayload } from '@/utils/gameplay/eventPayloads';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { chooseCampaignAction } from '../campaignAutomation';
import { createCampaignBattle, type ICampaignBattle } from '../campaignBattle';
import { commitSoloAction, stepSoloOpponent } from '../soloEncounter';

/** Replay the same deployment with the last producer before alternating turns. */
export function legacySoloOpening({ session, deployment }: ICampaignBattle) {
  const opening = getGameCreatedPayload(session.events[0]);
  if (!opening) throw new Error('Expected a campaign opening');
  return createCampaignBattle({
    sequencedTurns: false,
    matchId: session.id,
    startedAt: session.createdAt,
    config: session.config,
    deployment: { ...deployment, gameUnits: session.units },
    encounterMeta: opening.encounterMeta,
    hexTerrain: opening.hexTerrain,
  });
}

/** Use the public solo command for the side that owns the next choice. */
export function advanceSoloStep(
  access: ISoloCampaignAccess,
  battle: ICampaignBattle,
  playerOrder?: (unitId: string) => CampaignAction,
): ICampaignBattle {
  const { session } = battle;
  const winner = pendingInitiativeWinner(session);
  const active = campaignActivation(session);
  if (
    winner === GameSide.Opponent ||
    (active !== null &&
      session.currentState.units[active]?.side === GameSide.Opponent)
  ) {
    return stepSoloOpponent(access, session.id, session.events.length);
  }
  const action =
    active && playerOrder ? playerOrder(active) : chooseCampaignAction(battle);
  return commitSoloAction(access, session.id, session.events.length, action);
}
