/** Walks a campaign battle to a wanted activation by passing. */
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { GamePhase, GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

/** Accepted Pass/AdvancePhase commands only, until `stop` holds. A pending
 * initiative winner lets the player's side move first. */
export function drive(
  battle: ICampaignBattle,
  stop: (battle: ICampaignBattle) => boolean,
): ICampaignBattle {
  for (let step = 0; step < 80; step += 1) {
    if (stop(battle)) return battle;
    const active = campaignActivation(battle.session);
    battle = resolveCampaignAction(
      battle,
      active
        ? { kind: 'Pass', unitId: active }
        : pendingInitiativeWinner(battle.session)
          ? { kind: 'AdvancePhase', firstMover: GameSide.Player }
          : { kind: 'AdvancePhase' },
    );
  }
  throw new Error('The battle never reached the requested activation');
}

/** True while `unitId` is the one to act in `phase`. */
export const activation =
  (phase: GamePhase, unitId: string) =>
  ({ session }: ICampaignBattle): boolean =>
    session.currentState.phase === phase &&
    campaignActivation(session) === unitId;
