/**
 * The three places that offer a contract battle hand the planet to the weather
 * rule, only in a campaign that asks for it.
 *
 * @module campaign/scenario/__tests__/weatherRestrictions.callers
 */

import { loadStarMap } from '@/lib/starmap/starMap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { type IContract } from '@/types/campaign/Mission';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import { COMBAT_FORCE_OPTIONS } from '@/types/campaign/options/combatForceOptions';
import { type IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';

import { newContractRules } from '../../contracts/contractCompletion';
import { convoyInterdiction } from '../../contracts/convoyInterdiction';
import { applyPreset } from '../../presetService';
import {
  createMockCampaign,
  createMockContract,
  createMockTeam,
} from '../../processors/__tests__/scenarioGenerationFixtures.test-helpers';
import { contractEventsProcessor } from '../../processors/contractEventsProcessor';
import { createScenarioGenerationProcessor } from '../../processors/scenarioGenerationProcessor';

beforeAll(loadStarMap);

const SEEDS = Array.from({ length: 400 }, (_, seed) => seed);

function onWorld(systemId: string, seed: number, fits?: boolean) {
  const term = { startDate: '3025-01-01', endDate: '3025-12-31' };
  const contract = createMockContract({
    systemId,
    ...term,
    ...newContractRules(term, { useAtBScenarios: true }),
  });
  const campaign: ICampaign & { rngSeed: number } = {
    ...createMockCampaign({
      combatTeams: [createMockTeam()],
      missions: new Map([[contract.id, contract]]),
    }),
    options: {
      ...createDefaultCampaignOptions(),
      useAtBScenarios: true,
      difficultyMultiplier: 1,
      weatherFitsPlanet: fits,
    },
    rngSeed: seed,
  };
  return { campaign, contract };
}

const offeredBy = (campaign: ICampaign) =>
  [...(campaign.missions.values() as Iterable<IContract>)].flatMap(
    ({ battles }) => (battles ?? []).map(({ conditions }) => conditions),
  );

type Caller = (
  systemId: string,
  seed: number,
  fits?: boolean,
) => IScenarioConditions[];

const CALLERS: readonly (readonly [string, Caller])[] = [
  [
    'a convoy to interdict',
    (systemId, seed, fits) => {
      const { campaign, contract } = onWorld(systemId, seed, fits);
      const battle = convoyInterdiction(campaign, contract, createMockTeam());
      return [battle.conditions!];
    },
  ],
  [
    'a monthly contract event',
    (systemId, seed, fits) => {
      const { campaign } = onWorld(systemId, seed, fits);
      const date = new Date('3025-02-01T00:00:00.000Z');
      return offeredBy(
        contractEventsProcessor.process(
          { ...campaign, currentDate: date },
          date,
        ).campaign,
      ) as IScenarioConditions[];
    },
  ],
  [
    'a weekly battle',
    (systemId, seed, fits) => {
      const { campaign } = onWorld(systemId, seed, fits);
      const random = new SeededRandom(seed);
      const monday = new Date('3025-01-31T00:00:00.000Z');
      return offeredBy(
        createScenarioGenerationProcessor(() => random.next()).process(
          { ...campaign, currentDate: monday },
          monday,
        ).campaign,
      ) as IScenarioConditions[];
    },
  ],
];

describe.each(CALLERS)('the weather of %s', (_name, offer) => {
  const drawn = (systemId: string, fits?: boolean) => {
    const battles = SEEDS.flatMap((seed) => offer(systemId, seed, fits));
    return {
      weather: [...new Set(battles.map(({ weather }) => weather))].sort(),
      wind: [...new Set(battles.map(({ wind }) => wind))].sort(),
    };
  };

  // Rest Stop is a world in vacuum; over an asteroid belt there is no weather
  // whatever the option says.
  it('is none in a vacuum', () => {
    expect(drawn('Rest Stop', true)).toEqual({
      weather: ['clear'],
      wind: ['none'],
    });
  });

  // Standard air at 39 °C: too warm for snow and sleet, yet not extreme, so
  // only `celsius` knows it and `temperature` does not.
  it('has rain but no snow on a hot world', () => {
    const { weather } = drawn('Abbadiyah', true);
    expect(weather).toContain('light_rain');
    expect(weather).not.toContain('snow');
    expect(weather).not.toContain('sleet');
  });

  it.each([undefined, false])('is as drawn with the option %s', (fits) => {
    const { weather, wind } = drawn('Rest Stop', fits);
    expect(weather).toEqual(expect.arrayContaining(['snow', 'light_rain']));
    expect(wind).toContain('strong');
  });
});

it('is on in a new campaign and off in one saved without it', () => {
  expect(
    applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY)
      .weatherFitsPlanet,
  ).toBe(true);
  expect(createDefaultCampaignOptions().weatherFitsPlanet).toBeUndefined();
  // What the options page shows for that save.
  expect(COMBAT_FORCE_OPTIONS.weatherFitsPlanet!.defaultValue).toBe(false);
  expect(
    CAMPAIGN_OPTION_SECTIONS.flatMap(({ options }) => options).find(
      ({ key }) => key === 'weatherFitsPlanet',
    ),
  ).toMatchObject({ whenAbsent: false });
});
