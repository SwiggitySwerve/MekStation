import type { CommandRights } from '@/types/campaign/Mission';

import { factionForceEntries } from '@/constants/scenario/rats/factionForces';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  CombatRole,
  type IScenarioConditions,
} from '@/types/campaign/scenario/scenarioTypes';

import { battleAllies, encounterAllies } from '../contractBattles';
import { drawEmployerAllies } from '../employerAllies';

const DAY = new Date('3025-01-06T12:00:00.000Z');

const mercenaries = { campaignType: CampaignType.MERCENARY };

const contract = (commandRights: CommandRights, terms: object | null = {}) => ({
  ...createContract({
    id: 'c1',
    name: 'Raid',
    employerId: 'Federated Suns',
    targetId: 'Draconis Combine',
    paymentTerms: createPaymentTerms({ basePayment: new Money(900) }),
    commandRights,
  }),
  ...(terms && { terms: terms as never }),
});

const draw = (
  offered: ReturnType<typeof contract>,
  role = CombatRole.FRONTLINE,
  conditions: IScenarioConditions = {} as IScenarioConditions,
  roll = 0.5,
) =>
  drawEmployerAllies(
    mercenaries,
    offered,
    { role, conditions },
    DAY,
    () => roll,
  );

const tonnage = (unitRef: string) =>
  factionForceEntries('FS', 3025).find(
    ({ sourceUnitId }) => sourceUnitId === unitRef,
  )!.tonnage;

beforeAll(async () => {
  await loadStarMap();
});

it.each([
  ['Integrated', 2],
  ['House', 1],
  ['Liaison', 0],
  ['Independent', 0],
] as const)('under %s command the employer sends %i', (rights, count) => {
  expect(draw(contract(rights))).toHaveLength(count);
});

it.each([
  [CombatRole.FRONTLINE, 40, 55],
  [CombatRole.MANEUVER, 40, 55],
  [CombatRole.PATROL, 20, 35],
  [CombatRole.TRAINING, 20, 35],
])('sends its own %s forces a unit of %i to %i tons', (role, least, most) => {
  for (const roll of [0, 0.3, 0.6, 0.99]) {
    const [ally] = draw(contract('House'), role, undefined, roll);
    expect(tonnage(ally.unitRef)).toBeGreaterThanOrEqual(least);
    expect(tonnage(ally.unitRef)).toBeLessThanOrEqual(most);
    expect(ally.name).toMatch(/\S/);
  }
});

it('sends none without agreed terms, nor where a unit could not breathe', () => {
  expect(draw(contract('Integrated', null))).toEqual([]);
  for (const atmosphere of ['vacuum', 'trace'] as const)
    expect(
      draw(contract('Integrated'), undefined, {
        atmosphere,
      } as IScenarioConditions),
    ).toEqual([]);
});

it('finds the allies of the battle an encounter was opened for', () => {
  const allies = [{ unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' }];
  const battle = { id: 'b', encounterId: 'e', allies } as never;
  const missions = new Map([
    ['c1', { ...contract('House'), battles: [battle] }],
  ]);
  expect(encounterAllies({ missions }, 'e')).toEqual(allies);
  expect(encounterAllies({ missions }, 'other')).toEqual([]);
  const coopSession = { mode: 'host' } as never;
  expect(encounterAllies({ missions, coopSession }, 'e')).toEqual([]);
  expect(battleAllies({ coopSession }, battle)).toEqual([]);
});
