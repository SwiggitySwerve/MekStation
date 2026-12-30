import type { IBattleMission } from '@/types/scenario/BattleMission';

import { createDemoSession } from '@/__fixtures__/gameplay/demoSession';
import { GameSide, GameStatus, type IGameSession } from '@/types/gameplay';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { crippleVictoryToken } from '@/utils/gameplay/objectives/crippleCondition';
import { customVictoryToken } from '@/utils/gameplay/objectives/customCondition';
import { RETREAT_VICTORY_TOKEN } from '@/utils/gameplay/objectives/retreatCondition';

import { boardResult } from '../battleResultBanner';

const { Player, Opponent, Third } = GameSide;
const lobby = { [Player]: 'Alpha', [Opponent]: 'Bravo' };

function finished(
  winner: GameSide | 'draw',
  reason: string,
  condition?: string | IBattleMission,
): IGameSession {
  const demo = createDemoSession();
  const config =
    typeof condition === 'string'
      ? { ...demo.config, victoryConditions: [condition] }
      : demo.config;
  const units =
    winner === Third
      ? [...demo.units, { ...demo.units[0], id: 'third', side: Third }]
      : demo.units;
  const opening = createGameCreatedEvent({
    gameId: demo.id,
    config,
    units,
    mission: typeof condition === 'object' ? condition : undefined,
  });
  return {
    ...demo,
    config,
    units,
    events: [opening, ...demo.events.slice(1)],
    currentState: {
      ...demo.currentState,
      status: GameStatus.Completed,
      result: { winner, reason },
    },
  };
}

it('has no result while the battle is in progress', () => {
  expect(boardResult(createDemoSession(), Player)).toBeUndefined();
});

it('names the withdrawing side for a spectator and addresses the player who withdrew', () => {
  const session = finished(Opponent, 'objective', RETREAT_VICTORY_TOKEN);
  expect(boardResult(session, null, lobby)).toEqual({
    named: 'Bravo wins',
    stage: 'Bravo wins',
    heading: 'Battle Over',
    icon: null,
    kind: 'withdrawal',
    reason: 'Alpha withdrew',
  });
  expect(boardResult(session, Player, lobby)).toMatchObject({
    stage: 'You lost',
    reason: 'Your Force Withdrew',
  });
});

it('names the crippled force for a game master without a side or lobby', () => {
  const session = finished(Player, 'objective', crippleVictoryToken());
  expect(boardResult(session, null)).toMatchObject({
    stage: 'Player wins',
    icon: null,
    kind: 'crippled',
    reason: 'Opponent crippled',
  });
});

it.each(['concede', 'destruction'])(
  'names the last side standing for a free-for-all loser after %s',
  (reason) => {
    const session = finished(Third, reason);
    expect(boardResult(session, Player)).toEqual({
      named: 'Charlie wins',
      stage: 'You lost',
      heading: 'DEFEAT',
      icon: 'defeat',
      kind: 'destroyed',
      reason: 'Charlie wins · Last side standing',
    });
    expect(boardResult(session, Third)).toMatchObject({
      stage: 'You won',
      icon: 'trophy',
      reason: 'Last side standing',
    });
    expect(boardResult(session, null)).toMatchObject({
      stage: 'Charlie wins',
      icon: null,
      reason: 'Last side standing',
    });
  },
);

it('shows the same draw to a player and an observer at the round limit', () => {
  const session = finished('draw', 'turn_limit');
  for (const side of [Player, null]) {
    expect(boardResult(session, side)).toEqual({
      named: 'Draw',
      stage: 'Draw',
      heading: 'DRAW',
      icon: 'draw',
      kind: 'timeUp',
      reason: 'Round limit reached',
    });
  }
});

it('distinguishes an ordinary objective from a missed custom objective', () => {
  expect(boardResult(finished(Player, 'objective'), Player)).toMatchObject({
    stage: 'You won',
    kind: 'objective',
    reason: 'Objective complete',
  });
  const session = finished(Opponent, 'objective', customVictoryToken());
  expect(boardResult(session, Player)).toMatchObject({
    stage: 'You lost',
    kind: 'objectiveMissed',
    reason: 'Custom Objective Not Met',
  });
});

it('reports a captured base from the attacking and defending sides', () => {
  const session = finished(Opponent, 'objective', {
    kind: 'base',
    attacker: 'opponent',
  });
  expect(boardResult(session, Opponent)).toMatchObject({
    kind: 'objective',
    reason: 'Base Taken',
  });
  expect(boardResult(session, Player)).toMatchObject({
    kind: 'objective',
    reason: 'Base Lost',
  });
});

it('reports ordinary elimination from each side without repeating the winner', () => {
  const session = finished(Opponent, 'destruction');
  expect(boardResult(session, Opponent)).toMatchObject({
    named: 'Opponent wins',
    stage: 'You won',
    heading: 'VICTORY',
    icon: 'trophy',
    kind: 'destroyed',
    reason: 'Last side standing',
  });
  expect(boardResult(session, Player)).toMatchObject({
    stage: 'You lost',
    icon: 'defeat',
    kind: 'destroyed',
    reason: 'No units left',
  });
});

it('explains a recorded abort without showing the internal reason code', () => {
  expect(boardResult(finished('draw', 'aborted'), Player)).toMatchObject({
    stage: 'Draw',
    kind: 'aborted',
    reason: 'Battle Aborted',
  });
});

it('still recognizes a legacy withdrawal recorded without the objective token', () => {
  expect(boardResult(finished(Opponent, 'withdrawal'), Player)).toMatchObject({
    stage: 'You lost',
    kind: 'withdrawal',
    reason: 'Withdrawal',
  });
});

it.each(['', 'unknown_scenario_end', 'constructor'])(
  'keeps the winner when the reason is %j',
  (reason) => {
    expect(boardResult(finished(Player, reason), Player)).toMatchObject({
      stage: 'You won',
      kind: 'battle',
      reason: 'Battle logged',
    });
  },
);
