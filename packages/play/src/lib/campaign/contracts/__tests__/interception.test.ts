/** The battle of a force intercepted on its way to another one. */
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import {
  createContract,
  type IContract,
  isContract,
} from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainPreset, VictoryConditionType } from '@/types/encounter';

import { battleSetup } from '../../encounter/buildEncounterFromScenario';
import { battleToFight, openBattles } from '../contractBattles';
import { enemyKeepsField, withInterceptions } from '../interception';

const MAIN = {
  id: 'scn-1',
  forceId: 'alpha',
  role: CombatRole.PATROL,
  enemy: 'Kurita',
  scenarioType: 'standup',
  conditions: { light: 'night' },
  strengthPercent: 130,
  turningPoint: false,
  offeredOn: '3025-01-01',
  dueOn: '3025-01-08',
  reinforcements: {
    recon: { result: 'late', delay: 2, unitIds: ['recon-1'] },
    fire: { result: 'intercepted', unitIds: ['fire-1', 'fire-2'] },
  },
} as unknown as IContractBattle;
const CONTRACT: IContract = {
  ...createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
  }),
  battles: [MAIN],
};
const CAMPAIGN = {
  id: 'campaign-1',
  currentDate: new Date('3025-01-03T00:00:00.000Z'),
  combatTeams: [
    { forceId: 'fire', role: CombatRole.FRONTLINE, battleChance: 0 },
  ],
};
const after = withInterceptions(CONTRACT, MAIN, CAMPAIGN);
const own = isContract(after) ? after.battles![1] : undefined;

it('is offered for that day alone, against an enemy as strong as the force', () => {
  expect(own).toEqual({
    id: 'scn-1-intercepted-fire',
    forceId: 'fire',
    role: CombatRole.FRONTLINE,
    enemy: 'Kurita',
    scenarioType: 'reinforcements_intercepted',
    isAttacker: false,
    conditions: MAIN.conditions,
    strengthPercent: 100,
    turningPoint: false,
    offeredOn: '3025-01-03',
    dueOn: '3025-01-03',
    interceptedFrom: { battleId: 'scn-1', unitIds: ['fire-1', 'fire-2'] },
  });
  expect(openBattles(after)).toHaveLength(2);
});

it('comes once, and not at all when nobody was intercepted', () => {
  expect(withInterceptions(after, MAIN, CAMPAIGN)).toBe(after);
  expect(
    withInterceptions(CONTRACT, { ...MAIN, reinforcements: {} }, CAMPAIGN),
  ).toBe(CONTRACT);
});

it('stays open on its own when the battle it was meant for is over', () => {
  if (!isContract(after)) throw new Error('not a contract');
  const over = {
    ...after,
    battles: after.battles!.map((battle) =>
      battle.id === MAIN.id ? { ...battle, matchId: 'match-main' } : battle,
    ),
  };
  expect(openBattles(over)).toEqual([own]);
  expect(battleToFight(over)).toEqual(own);
});

it('is won by crippling a third of the enemy, on rough ground', () => {
  const { mapConfig, victoryConditions } = battleSetup(own!);
  expect(mapConfig.terrain).toBe(TerrainPreset.Rough);
  expect(victoryConditions).toEqual([
    { type: VictoryConditionType.Cripple, threshold: 33 },
  ]);
});

it('leaves its field to the enemy, unlike other battles', () => {
  const result = (scenarioId: string) => ({ matchId: 'match-1', scenarioId });
  expect(enemyKeepsField(after, result('scn-1-intercepted-fire'))).toBe(true);
  expect(enemyKeepsField(after, result('scn-1'))).toBe(false);
  expect(enemyKeepsField(undefined, result('scn-1'))).toBe(false);
});
