import { GamePhase } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import type { ICampaignBattle } from '../campaignBattle';

import { stepCampaignAutomation } from '../campaignAutomation';
import { open, opponentId, playerId } from './campaignBattleFixture';

function distance({ session }: ICampaignBattle): number {
  const { units } = session.currentState;
  return hexDistance(units[playerId].position, units[opponentId].position);
}

it('closes on the enemy when the computer plays a campaign battle', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let battle = open({ seed, damaged: false });
    while (battle.session.currentState.phase !== GamePhase.Movement)
      battle = stepCampaignAutomation(battle);
    const before = distance(battle);
    while (battle.session.currentState.phase === GamePhase.Movement)
      battle = stepCampaignAutomation(battle);
    expect({ seed, closed: distance(battle) <= before / 2 }).toEqual({
      seed,
      closed: true,
    });
  }
});
