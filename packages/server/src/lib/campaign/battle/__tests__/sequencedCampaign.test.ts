// @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  chooseCampaignAction,
  playCampaignBattle,
  stepCampaignAutomation,
} from '../campaignAutomation';
import {
  resolveCampaignAction,
  saveCampaignBattle,
  recoverCampaignBattle,
  rewindCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import { open } from './campaignBattleFixture';

const live = () => open({ sequencedTurns: true });
function recover(battle: ICampaignBattle) {
  return recoverCampaignBattle(
    JSON.parse(JSON.stringify(saveCampaignBattle(battle))),
  );
}
it('requires the winning side and restores the same roll and decision before and after rewind', () => {
  const first = live();
  const roll = { kind: 'AdvancePhase' };
  const afterRoll = resolveCampaignAction(first, roll, GameSide.Player);
  const winner = pendingInitiativeWinner(afterRoll.session)!;
  expect(winner).toBeTruthy();
  const choice = { ...roll, firstMover: winner };
  expect(() => resolveCampaignAction(first, choice)).toThrow();
  expect(() => resolveCampaignAction(afterRoll, roll)).toThrow();
  expect(() =>
    resolveCampaignAction(afterRoll, choice, opposingSide(winner)),
  ).toThrow();
  expect(chooseCampaignAction(afterRoll)).toEqual({
    ...roll,
    firstMover: opposingSide(winner),
  });
  const after = recover(
    resolveCampaignAction(recover(afterRoll), choice, winner),
  );
  const id = getActivePhaseUnitId(after.session)!;
  expect(after.session.currentState.units[id].side).toBe(winner);
  expect(after.diceState).toBe(afterRoll.diceState);
  expect(after.session.currentState.phase).toBe(GamePhase.Movement);
  const rewound = rewindCampaignBattle(
    after,
    afterRoll.session.events.length - 1,
  );
  expect(saveCampaignBattle(rewound)).toEqual(saveCampaignBattle(afterRoll));
  expect(
    saveCampaignBattle(resolveCampaignAction(rewound, choice, winner)),
  ).toEqual(saveCampaignBattle(after));
  expect(() => resolveCampaignAction(open(), choice)).toThrow();
});
it('uses the same seeded flow during simulation, including after an intermediate save', () => {
  const first = live();
  expect(first.session.currentState.sequencedTurns).toBe(true);
  let battle = first;
  for (let n = 0; n < 6; n++) battle = stepCampaignAutomation(battle);
  const played = playCampaignBattle(recover(battle));
  expect(played.session.currentState.status).toBe(GameStatus.Completed);
  expect(saveCampaignBattle(played)).toEqual(
    saveCampaignBattle(playCampaignBattle(first)),
  );
  expect(saveCampaignBattle(recover(played))).toEqual(
    saveCampaignBattle(played),
  );
}, 30000);
