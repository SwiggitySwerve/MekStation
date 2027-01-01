/** Which encounter a contract battle is fought in once it was opened twice. */
import assert from 'node:assert/strict';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { applyContractDelta } from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  awaitsBattle,
  isBattleEncounter,
  isReplacedEncounter,
  linkBattleEncounter,
  orderBattle,
  settleBattle,
  wasDecidedOtherwise,
} from '../contractBattles';
import { newContractRules, recommendedVerdict } from '../contractCompletion';

const BATTLE = { id: 'battle-1', forceId: 'f' } as IContractBattle;
const contract: IContract = {
  ...createContract({
    id: 'contract-1',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  }),
  battles: [BATTLE],
};
const opened = (...encounterIds: readonly string[]) =>
  encounterIds.reduce(
    (mission, id) => linkBattleEncounter(mission, BATTLE.id, id),
    contract,
  );
const from = (scenarioId: string, matchId = `match-${scenarioId}`) => ({
  matchId,
  scenarioId,
});

it('saves nothing more for a battle opened once, or again in the same encounter', () => {
  expect(opened('a', 'a').battles).toEqual([{ ...BATTLE, encounterId: 'a' }]);
});

it.each<[readonly string[], readonly string[]]>([
  [['a', 'b'], ['a']],
  [['a', 'b', 'b'], ['a']],
  [
    ['a', 'b', 'c'],
    ['a', 'b'],
  ],
  // Its own again: the other one is the replaced one now.
  [['a', 'b', 'a'], ['b']],
])('opened in %j, only the last counts', (order, replaced) => {
  const mission = opened(...order);
  const last = order[order.length - 1];
  expect(wasDecidedOtherwise(mission, from(last), [])).toBe(false);
  expect(awaitsBattle(mission, last)).toBe(true);
  for (const id of replaced) {
    expect(wasDecidedOtherwise(mission, from(id), [])).toBe(true);
    expect(awaitsBattle(mission, id)).toBe(false);
    expect(isReplacedEncounter([mission], id)).toBe(true);
    // No battle needs it any more, so the player may delete it.
    expect(isBattleEncounter(mission, id)).toBe(false);
  }
  expect(wasDecidedOtherwise(mission, from('own'), [])).toBe(false);
  expect(awaitsBattle(mission, 'own')).toBe(true);
  expect(isReplacedEncounter([mission], 'own')).toBe(false);
  expect(isReplacedEncounter([mission], last)).toBe(false);
  expect(isBattleEncounter(mission, last)).toBe(true);
});

it('stays replaced when the battle is ordered again after it was called off', () => {
  const again = orderBattle(opened('a', 'b'), BATTLE);
  expect(wasDecidedOtherwise(again, from('a'), [])).toBe(true);
  expect(wasDecidedOtherwise(again, from('b'), [])).toBe(false);
});

it('leaves a hosted result to the server, which settles the battle with it', () => {
  const hosted = from('a', coopMissionMatchId('campaign', 'room', contract.id));
  const mission = opened('a', 'b');
  expect(wasDecidedOtherwise(mission, hosted, [])).toBe(false);
  const settled = settleBattle(mission, {
    ...hosted,
    unitDeltas: [],
  } as never);
  expect(settled.battles?.[0].matchId).toBe(hosted.matchId);
  expect(wasDecidedOtherwise(settled, from('b'), [])).toBe(true);
});

it.each([
  ['won', GameSide.Player, 2],
  ['lost', GameSide.Opponent, -2],
])(
  'scores a battle %s alone once, though its hosted match ends later',
  (_how, winner, score) => {
    const signed = {
      ...opened('a'),
      startDate: '3025-07-01T12:00:00.000Z',
      endDate: '3025-10-01T12:00:00.000Z',
    };
    const other = { ...BATTLE, id: 'battle-2' };
    const missions = new Map([
      [
        contract.id,
        {
          ...signed,
          ...newContractRules(signed, { useAtBScenarios: true }),
          battles: [...signed.battles!, other],
        },
      ],
    ]);
    const count = (matchId: string, scenarioId: string, by: GameSide) =>
      applyContractDelta(
        { ...createCampaign('Raid', 'mercenary'), missions },
        missions,
        {
          matchId,
          scenarioId,
          contractId: contract.id,
          endReason: CombatEndReason.Destruction,
          report: { winner: by },
          unitDeltas: [],
        } as unknown as ICombatOutcome,
      )?.contract;
    const match = (number: number) =>
      coopMissionMatchId('campaign', 'room', contract.id, number);

    count('alone', 'a', winner);
    // Both results stay listed: the next match id follows their number.
    const counted = count(match(0), BATTLE.id, GameSide.Player);
    assert.ok(counted);
    expect(counted.lifecycle?.results).toEqual([
      expect.objectContaining({ matchId: 'alone' }),
      expect.objectContaining({ matchId: match(0), result: 'unscored' }),
    ]);
    expect(counted.battles?.[0].matchId).toBe('alone');
    expect(recommendedVerdict(counted)).toMatchObject({ score });

    // Another battle scores for itself.
    const next = count(match(2), other.id, GameSide.Player);
    assert.ok(next);
    expect(recommendedVerdict(next)).toMatchObject({ score: score + 2 });
  },
);
