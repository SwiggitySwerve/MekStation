/** @spec openspec/specs/campaign-combat-loop/spec.md */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import {
  campaignActivation,
  type CampaignAction,
} from '@/lib/campaign/battle/campaignAction';
import { GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { ICampaignBattle } from '../campaignBattle';

import { chooseCampaignAction } from '../campaignAutomation';
import { commitSoloAction, stepSoloOpponent } from '../soloEncounter';
import { reopenCampaignBattle } from './replayCampaignBattle';

/** Replay the same deployment with the last producer before alternating turns. */
export function legacySoloOpening(battle: ICampaignBattle) {
  return reopenCampaignBattle(battle, false);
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
