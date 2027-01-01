/**
 * Sixty days of a seeded campaign with weekly battles, monthly events and
 * convoys to stop, through the real day pipeline: without Planet Maps as it was
 * before battles had sites, and with it only what a site changes.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { sha256Sync, toCanonicalJson } from '@/utils/events/hashUtils';

import {
  campaignDayStores,
  useCampaignRosterStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { orderBattle } from '../../contracts/contractBattles';
import { newContractRules } from '../../contracts/contractCompletion';
import {
  convoyInterdiction,
  interdictionForces,
} from '../../contracts/convoyInterdiction';
import { DayPipelineRegistry } from '../../dayPipeline';
import { serializeCampaign } from '../../persistence/serializeCampaign';
import {
  createMockCampaign,
  createMockContract,
  createMockTeam,
} from '../../processors/__tests__/scenarioGenerationFixtures.test-helpers';
import { builtinProcessors } from '../../processors/processorRegistration';

beforeAll(loadStarMap);
beforeEach(() => useCampaignRosterStore.getState().reset());

const DAYS = 60;

function startingCampaign(planetMaps?: boolean): ICampaign {
  const term = { startDate: '3025-01-01', endDate: '3025-12-31' };
  const contracts = ['Tharkad', 'Terra', 'Hesperus II'].map((systemId, i) =>
    createMockContract({
      id: `contract-${i}`,
      name: `Contract ${i}`,
      systemId,
      employerId: 'Davion',
      targetId: 'Liao',
      commandRights: (['House', 'Integrated', 'Liaison'] as const)[i],
      terms: {} as IContract['terms'],
      ...term,
      ...newContractRules(term, { useAtBScenarios: true }),
    }),
  );
  return {
    ...createMockCampaign({
      currentDate: new Date('3025-01-01T00:00:00.000Z'),
      combatTeams: [
        createMockTeam({ battleChance: 60 }),
        createMockTeam({ forceId: 'force-002', role: CombatRole.PATROL }),
      ],
      missions: new Map(contracts.map((one) => [one.id, one])),
      options: {
        ...createDefaultCampaignOptions(),
        useAtBScenarios: true,
        difficultyMultiplier: 1,
        weatherFitsPlanet: true,
        ...(planetMaps !== undefined && { planetMaps }),
      },
    }),
    rngSeed: 9,
  } as ICampaign;
}

const contractsOf = (campaign: ICampaign) =>
  Array.from(campaign.missions.values()) as IContract[];
const battlesOf = (campaign: ICampaign): readonly IContractBattle[] =>
  contractsOf(campaign).flatMap(({ battles }) => battles ?? []);

/** Orders a convoy on every contract that has no other battle open. */
function withConvoys(campaign: ICampaign): ICampaign {
  return contractsOf(campaign).reduce((current, contract) => {
    const [force] = interdictionForces(current, contract);
    return force
      ? {
          ...current,
          missions: new Map(current.missions).set(
            contract.id,
            orderBattle(contract, convoyInterdiction(current, contract, force)),
          ),
        }
      : current;
  }, campaign);
}

function run(campaign: ICampaign): ICampaign {
  const pipeline = new DayPipelineRegistry();
  builtinProcessors(campaignDayStores).forEach(pipeline.register);
  let current = campaign;
  for (let day = 0; day < DAYS; day++) {
    const result = pipeline.processDay(
      day % 10 === 0 ? withConvoys(current) : current,
    );
    if (result.failure) throw result.failure.error;
    current = result.campaign;
  }
  return current;
}

/** Everything a save keeps, but for the times of day it was made at. */
const kept = (campaign: ICampaign): unknown =>
  JSON.parse(
    JSON.stringify(serializeCampaign(campaign), (key, value: unknown) =>
      key === 'updatedAt' || key === 'createdAt' ? undefined : value,
    ),
  );
const digest = (value: unknown) => sha256Sync(toCanonicalJson(value));

// Both values were recorded from commit d5bfa239e6, before any battle had a
// site. Another value here means that Planet Maps, or something else, moved a
// draw of a campaign that is already running.
it('is the campaign it was before, without Planet Maps', () => {
  const campaign = run(startingCampaign());
  const battles = battlesOf(campaign);
  const ofKind = (part: string) =>
    battles.filter(({ id }) => id.includes(part)).length;
  expect({
    battles: battles.length,
    events: ofKind('-event-'),
    convoys: ofKind('-convoy-'),
  }).toMatchInlineSnapshot(`
{
  "battles": 19,
  "convoys": 4,
  "events": 2,
}
`);
  expect(digest(kept(campaign))).toMatchInlineSnapshot(
    `"a02f73e73a0b216cb8afda13c2e8e05a1bdb84fad1dcb946740682ef3561a350"`,
  );
});

it('meets the same enemies with Planet Maps, only at other places', () => {
  // Without the planet's limits, so that the weather is as it was drawn.
  const played = (planetMaps: boolean) => {
    const start = startingCampaign(planetMaps);
    return run({
      ...start,
      options: { ...start.options, weatherFitsPlanet: false },
    });
  };
  const [off, on] = [played(false), played(true)];
  const without = (campaign: ICampaign): unknown =>
    JSON.parse(
      JSON.stringify(kept(campaign), (key, value: unknown) =>
        key === 'site' || key === 'temperature' || key === 'planetMaps'
          ? undefined
          : value,
      ),
    );
  expect(battlesOf(on).every(({ site }) => site)).toBe(true);
  expect(battlesOf(off).some(({ site }) => site)).toBe(false);
  expect(without(on)).toEqual(without(off));
});
