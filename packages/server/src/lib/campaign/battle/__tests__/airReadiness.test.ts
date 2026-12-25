/**
 * Whom the air of a contract battle keeps home (MegaMek 48fcb2f64
 * PlanetaryConditions.java:622-693), and what a campaign saved earlier keeps.
 */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';

import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';
import { createScenarioGenerationProcessor } from '@/lib/campaign/processors/scenarioGenerationProcessor';
import {
  harmfulBattleAir,
  readAirRefusals,
} from '@/lib/campaign/readiness/airReadiness';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

const battleIn = (conditions: IScenarioConditions): IContractBattle => ({
  id: 'scn-1',
  forceId: 'lance-1',
  role: CombatRole.FRONTLINE,
  enemy: 'Kurita',
  scenarioType: 'probe',
  conditions,
  strengthPercent: 100,
  offeredOn: '3024-12-31',
  dueOn: '3025-01-07',
});

beforeAll(async () => {
  await loadStarMap();
  const disk = getNodeCanonicalUnitService();
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation((id, options) => disk.getById(id, options));
});
afterAll(() => jest.restoreAllMocks());

const UNITS = [
  ['atlas', 'atlas-as7-d'],
  ['tank', 'vehicles:manticore-heavy-tank'],
  ['sealed tank', 'vehicles:rommel-tank-sealed'],
  ['platoon', 'infantry:foot-platoon-laser'],
  ['trained platoon', 'infantry:foot-platoon-laser-xct'],
].map(([unitId, unitRef]) => ({ unitId, unitRef }));

it.each<[IScenarioConditions, readonly string[]]>([
  [{ atmosphere: 'standard' }, []],
  [{ atmosphere: 'thin' }, []],
  [{ atmosphere: 'high' }, []],
  [{ atmosphere: 'standard', taint: 'tainted' }, ['platoon']],
  [{ atmosphere: 'thin', taint: 'toxic' }, ['tank', 'platoon']],
  // The trained platoon has space suits.
  [{ atmosphere: 'vacuum' }, ['tank', 'platoon']],
  [{ temperature: 51 }, ['platoon']],
  [{ temperature: -31 }, ['platoon']],
  // The temperatures battles offered earlier drew.
  [{ temperature: 50 }, []],
  [{ temperature: -30 }, []],
  // Labels a battle offered earlier may carry.
  [{ atmosphere: 'toxic' }, []],
  [{ atmosphere: 'tainted' }, []],
  [{ atmosphere: 'dense' }, []],
])('in %j these stay home: %j', async (conditions, home) => {
  const air = harmfulBattleAir(battleIn(conditions));
  expect(Array.from((await readAirRefusals(UNITS, air)).keys())).toEqual(home);
});

it('says why in a sentence', async () => {
  const air = harmfulBattleAir(battleIn({ taint: 'toxic' }));
  expect((await readAirRefusals(UNITS, air)).get('tank')).toBe(
    'Cannot fight in toxic air: it has no environmental sealing.',
  );
  const heat = harmfulBattleAir(battleIn({ temperature: 85 }));
  expect((await readAirRefusals(UNITS, heat)).get('platoon')).toBe(
    'Cannot fight in extreme heat: its troops have no protective gear for it.',
  );
});

it('keeps an offer of an old save and takes the planet for the next one', () => {
  const old = battleIn({ gravity: 1, atmosphere: 'toxic', weather: 'clear' });
  const contract: IContract = {
    ...createContract({
      id: 'contract-1',
      name: 'Border Raid',
      employerId: 'Davion',
      targetId: 'Kurita',
      status: MissionStatus.ACTIVE,
      systemId: 'bremen-hl',
    }),
    battles: [old],
  };
  const base = createCampaign('Gray Dawn', 'mercenary');
  const saved = JSON.stringify(
    serializeCampaign({
      ...base,
      currentDate: new Date('3025-01-03T00:00:00.000Z'),
      options: { ...base.options, useAtBScenarios: true },
      combatTeams: [
        { forceId: 'lance-1', role: CombatRole.MANEUVER, battleChance: 100 },
      ],
      missions: new Map([[contract.id, contract]]),
    }),
  );
  const loaded = deserializeCampaignBody(JSON.parse(saved));
  const { campaign } = createScenarioGenerationProcessor(() => 0.01).process(
    loaded,
    loaded.currentDate,
  );
  const [kept, offered] = (campaign.missions.get('contract-1') as IContract)
    .battles!;
  expect(kept).toEqual(old);
  expect(harmfulBattleAir(kept)).toBeUndefined();
  expect(battleSetup(kept).mapConfig.conditions).toMatchObject({
    atmosphere: 'standard',
  });
  expect(offered.conditions).toMatchObject({ taint: 'toxic' });
  expect(harmfulBattleAir(offered)).toMatchObject({ taint: 'toxic' });
});
