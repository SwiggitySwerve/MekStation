/** Which encounter a contract battle is fought in once it was opened twice. */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

import {
  awaitsBattle,
  isBattleEncounter,
  isReplacedEncounter,
  linkBattleEncounter,
  orderBattle,
  settleBattle,
  wasDecidedOtherwise,
} from '../contractBattles';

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
