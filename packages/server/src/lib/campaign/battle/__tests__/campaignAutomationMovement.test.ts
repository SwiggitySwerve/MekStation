import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import type { ICampaignBattle } from '../campaignBattle';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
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

/** Every shot the computer proposes over a few whole battles. */
function shots(sequencedTurns: boolean) {
  const proposed: { twisted: boolean; accepted: boolean }[] = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let battle = open({ seed, damaged: false, sequencedTurns });
    while (
      battle.session.currentState.status === GameStatus.Active &&
      battle.session.currentState.turn < 12
    ) {
      const action = chooseCampaignAction(battle);
      const before = battle.session.events.length;
      battle = stepCampaignAutomation(battle);
      if (action.kind !== 'Attack') continue;
      proposed.push({
        twisted: action.secondaryFacing !== undefined,
        accepted: battle.session.events
          .slice(before)
          .some(({ type }) => type === GameEventType.AttackDeclared),
      });
    }
  }
  return proposed;
}

it('twists the torso to shoot in a campaign battle', () => {
  const twisted = shots(true).filter((shot) => shot.twisted);
  expect(twisted.length).toBeGreaterThan(0);
  expect(twisted.every((shot) => shot.accepted)).toBe(true);
});

it('does not twist in an older battle, which would refuse the shot', () => {
  const all = shots(false);
  expect(all.length).toBeGreaterThan(0);
  expect(all.some((shot) => shot.twisted)).toBe(false);
});
