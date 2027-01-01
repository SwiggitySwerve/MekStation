/**
 * The site a contract battle is offered with: every place that creates a
 * battle, its conditions, and that it stays the same afterwards.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import { COMBAT_FORCE_OPTIONS } from '@/types/campaign/options/combatForceOptions';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { siteRefusal } from '@/utils/gameplay/battlefield/recipe';
import { battleSiteSchema } from '@/utils/gameplay/battlefield/siteSchema';

import { climateFactsOf } from '../../../starmap/climateFacts';
import { declineBattle, orderBattle } from '../../contracts/contractBattles';
import { newContractRules } from '../../contracts/contractCompletion';
import { convoyInterdiction } from '../../contracts/convoyInterdiction';
import { withInterceptions } from '../../contracts/interception';
import {
  battleSetup,
  missionMapRadius,
} from '../../encounter/buildEncounterFromScenario';
import { applyPreset } from '../../presetService';
import {
  createMockCampaign,
  createMockContract,
  createMockTeam,
} from '../../processors/__tests__/scenarioGenerationFixtures.test-helpers';
import { contractEventsProcessor } from '../../processors/contractEventsProcessor';
import { createScenarioGenerationProcessor } from '../../processors/scenarioGenerationProcessor';
import { harmfulBattleAir } from '../../readiness/airReadiness';
import { drawBattleSite, SITE_RADIUS } from '../battleSite';

beforeAll(loadStarMap);

const MONDAY = new Date('3025-01-31T00:00:00.000Z');
const FIRST = new Date('3025-02-01T00:00:00.000Z');
const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);

interface IWorldOptions {
  readonly planetMaps?: boolean;
  readonly weatherFitsPlanet?: boolean;
}

function onWorld(
  systemId: string,
  seed: number,
  options: IWorldOptions = { planetMaps: true },
) {
  const term = { startDate: '3025-01-01', endDate: '3025-12-31' };
  const contract = createMockContract({
    systemId,
    ...term,
    ...newContractRules(term, { useAtBScenarios: true }),
  });
  const campaign: ICampaign & { rngSeed: number } = {
    ...createMockCampaign({
      currentDate: MONDAY,
      combatTeams: [
        createMockTeam({ battleChance: 90 }),
        createMockTeam({ forceId: 'force-002', battleChance: 90 }),
      ],
      missions: new Map([[contract.id, contract]]),
    }),
    options: {
      ...createDefaultCampaignOptions(),
      useAtBScenarios: true,
      difficultyMultiplier: 1,
      ...options,
    },
    rngSeed: seed,
  };
  return { campaign, contract };
}

const offeredBy = (campaign: ICampaign): readonly IContractBattle[] =>
  (Array.from(campaign.missions.values()) as IContract[]).flatMap(
    ({ battles }) => battles ?? [],
  );

type Offer = (
  systemId: string,
  seed: number,
  options?: IWorldOptions,
) => readonly IContractBattle[];

const weekly: Offer = (systemId, seed, options) => {
  const { campaign } = onWorld(systemId, seed, options);
  const random = new SeededRandom(seed);
  return offeredBy(
    createScenarioGenerationProcessor(() => random.next()).process(
      campaign,
      MONDAY,
    ).campaign,
  );
};
const monthly: Offer = (systemId, seed, options) => {
  const { campaign } = onWorld(systemId, seed, options);
  return offeredBy(
    contractEventsProcessor.process({ ...campaign, currentDate: FIRST }, FIRST)
      .campaign,
  );
};
const convoy: Offer = (systemId, seed, options) => {
  const { campaign, contract } = onWorld(systemId, seed, options);
  return [convoyInterdiction(campaign, contract, createMockTeam())];
};

/** The battles of many campaigns on one world. */
const many = (offer: Offer, systemId: string, options?: IWorldOptions) =>
  SEEDS.flatMap((seed) => offer(systemId, seed, options));

describe.each([
  ['a weekly battle', weekly],
  ['a monthly contract event', monthly],
  ['a convoy to interdict', convoy],
])('%s', (_name, offer) => {
  it('names a readable site of its planet, its map number and its version', () => {
    const battles = many(offer, 'Tharkad');
    expect(battles.length).toBeGreaterThan(5);
    for (const { site } of battles) {
      expect(battleSiteSchema.safeParse(site).success).toBe(true);
      expect(site!.profile).toEqual(
        siteProfile(
          climateFactsOf('tharkad', MONDAY),
          site!.siteNumber,
          {},
          SITE_RADIUS,
        ),
      );
      expect(
        siteRefusal(site!.profile, { radius: SITE_RADIUS }),
      ).toBeUndefined();
    }
    const numbers = (of: 'seed' | 'siteNumber') =>
      new Set(battles.map(({ site }) => site![of])).size;
    expect(numbers('seed')).toBe(battles.length);
    expect(numbers('siteNumber')).toBe(battles.length);
  });

  it('is fought in the heat or cold of its site, not of the planet', () => {
    const battles = many(offer, 'Tharkad');
    expect(battles.map(({ conditions }) => conditions.temperature)).toEqual(
      battles.map(({ site }) => site!.profile.celsius),
    );
    expect(
      new Set(battles.map(({ conditions }) => conditions.temperature)).size,
    ).toBeGreaterThan(1);
  });

  // Terra has 30 °C at its equator, where no snow falls; its cooler sites have
  // snow all the same, and its hottest ones none.
  it('has snow by the heat of its site, where weather fits the planet', () => {
    const at = (weatherFitsPlanet: boolean) =>
      many(offer, 'Terra', { planetMaps: true, weatherFitsPlanet }).map(
        ({ site, conditions }) => ({
          hot: site!.profile.celsius >= 30,
          weather: conditions.weather!,
        }),
      );
    const isSnow = (weather: string) => /snow|sleet/.test(weather);
    const drawn = at(false);
    const snowy = drawn.filter(({ weather }) => isSnow(weather));
    expect(snowy.some(({ hot }) => !hot)).toBe(true);
    // The rest of the weather stays as it was drawn.
    expect(at(true)).toEqual(
      drawn.map(({ hot, weather }) => ({
        hot,
        weather: hot && isSnow(weather) ? 'clear' : weather,
      })),
    );
  });

  it.each([undefined, false])('has none with the option %s', (planetMaps) => {
    const battles = many(offer, 'Tharkad', { planetMaps });
    expect(battles.length).toBeGreaterThan(5);
    expect(battles.filter((battle) => 'site' in battle)).toEqual([]);
  });

  it('is the same when the day is played again', () => {
    expect(many(offer, 'Terra')).toEqual(many(offer, 'Terra'));
  });

  it('has none over an asteroid belt or in a system nobody knows', () => {
    const belt = starMap()
      .systemsOn(MONDAY)
      .find(({ id }) => starMap().planetOn(id, MONDAY).kind === 'belt')!;
    for (const world of [belt.id, 'No Such System'])
      for (const battle of many(offer, world))
        expect(battle).not.toHaveProperty('site');
  });
});

it('gives two forces of one day two different sites', () => {
  const pairs = SEEDS.map((seed) => weekly('Terra', seed)).filter(
    (battles) => battles.length === 2,
  );
  expect(pairs.length).toBeGreaterThan(5);
  for (const [one, other] of pairs) {
    expect(one!.site!.seed).not.toBe(other!.site!.seed);
    expect(one!.site!.siteNumber).not.toBe(other!.site!.siteNumber);
  }
});

describe('a convoy ordered again', () => {
  const { campaign, contract } = onWorld('Terra', 3);
  const order = (on: IContract) =>
    orderBattle(on, convoyInterdiction(campaign, on, createMockTeam()));

  it('is at the same site after it was called off that day', () => {
    const ordered = order(contract);
    const [battle] = ordered.battles!;
    const again = order(declineBattle(ordered, battle!.id, MONDAY));
    expect(battle!.site).toBeDefined();
    expect(again.battles).toEqual([battle]);
  });

  it('keeps a site an older version drew, with its heat', () => {
    const ordered = order(contract);
    const [battle] = ordered.battles!;
    const site: IBattleSite = {
      ...battle!.site!,
      profile: { ...battle!.site!.profile, celsius: -45, landform: 'canyon' },
      generatorVersion: 99,
    };
    const conditions = { ...battle!.conditions, temperature: -45 };
    const kept = order({
      ...ordered,
      battles: [{ ...battle!, site, conditions }],
    });
    expect(kept.battles).toEqual([{ ...battle, site, conditions }]);
  });

  it('stays on the ground it was first ordered on, before Planet Maps', () => {
    const ordered = order(contract);
    const { site: _site, ...battle } = ordered.battles![0]!;
    const conditions = { ...battle.conditions, temperature: -45 };
    const before = { ...battle, conditions };
    const [kept] = order({ ...ordered, battles: [before] }).battles!;
    expect(kept).toEqual(before);
    expect(kept).not.toHaveProperty('site');
  });
});

describe('the battle of an intercepted force', () => {
  /** What a force on its way to `parent` is caught in. */
  const caughtOnTheWay = (
    world: string,
    seed: number,
    parent: IContractBattle,
  ) => {
    const { campaign, contract } = onWorld(world, seed);
    const after = withInterceptions(
      { ...contract, battles: [parent] },
      {
        ...parent,
        reinforcements: { fire: { result: 'intercepted', unitIds: ['f'] } },
      },
      campaign,
    ) as IContract;
    return after.battles![1]!;
  };

  it.each(['Terra', 'Tharkad', 'Hesperus II', 'Rest Stop'])(
    'is among hills in the climate, latitude and heat of the other: %s',
    (world) => {
      const parents = many(convoy, world);
      let hills = 0;
      parents.forEach((parent, seed) => {
        const { site, conditions } = caughtOnTheWay(world, seed, parent);
        const { climate, latitude, celsius } = parent.site!.profile;
        expect(site!.profile).toMatchObject({ climate, latitude, celsius });
        expect(conditions).toEqual(parent.conditions);
        expect(site!.siteNumber).toBe(parent.site!.siteNumber);
        expect(site!.seed).not.toBe(parent.site!.seed);
        expect(battleSiteSchema.safeParse(site).success).toBe(true);
        if (site!.profile.landform === 'hills') hills += 1;
      });
      expect(hills).toBe(parents.length);
    },
  );

  // Hills are offered in every climate today, so the site of another version
  // stands in for one that has none.
  it('keeps the ground of the other where its climate has no hills', () => {
    const [parent] = convoy('Terra', 1);
    const profile = {
      ...parent!.site!.profile,
      climate: 'airless' as const,
    };
    const { site } = caughtOnTheWay('Terra', 1, {
      ...parent!,
      site: { ...parent!.site!, profile },
    });
    expect(site!.profile).toEqual(profile);
    expect(site!.seed).not.toBe(parent!.site!.seed);
  });

  it('has no site when the other has none, or none that can be read', () => {
    const [plain] = convoy('Terra', 1, {});
    const [sited] = convoy('Terra', 1);
    const broken = { ...sited, site: { seed: 'x' } } as never;
    expect(caughtOnTheWay('Terra', 1, plain!)).not.toHaveProperty('site');
    expect(caughtOnTheWay('Terra', 1, broken)).not.toHaveProperty('site');
  });
});

describe('heat and cold', () => {
  const START = new Date('3025-01-01T00:00:00.000Z');
  const sites = () => {
    const { campaign } = onWorld('Terra', 5);
    return starMap()
      .systemsOn(START)
      .flatMap(({ id }) =>
        ['a', 'b'].map((battle) => ({
          id,
          kind: starMap().planetOn(id, START).kind,
          site: drawBattleSite(campaign, { systemId: id }, battle, START),
        })),
      );
  };

  it('every system of the star map gives a site, but for the belts', () => {
    const drawn = sites();
    expect(drawn.length).toBeGreaterThan(6000);
    for (const { id, kind, site } of drawn) {
      if (kind === 'belt') expect([id, site]).toEqual([id, undefined]);
      else {
        expect([id, battleSiteSchema.safeParse(site).success]).toEqual([
          id,
          true,
        ]);
        const { water, celsius } = site!.profile;
        // The battle is hot above 50 °C, so ice never comes with it.
        if (water.startsWith('frozen_')) expect(celsius).toBeLessThan(0);
      }
    }
  });

  const setups = (battles: readonly IContractBattle[]) =>
    battles.map((battle) => ({
      celsius: battle.site!.profile.celsius,
      temperature: battleSetup(battle).mapConfig.conditions!.temperature,
      deadly: harmfulBattleAir(battle)?.temperature,
    }));

  // -11 to -30 °C at the equator of Artru: only the site can be extreme.
  it('a site below -30 °C makes a battle in extreme cold, which the air check sees', () => {
    expect(starMap().planetOn('artru', START).temperature).toBeUndefined();
    const cold = setups(many(convoy, 'Artru')).filter(
      ({ celsius }) => celsius < -30,
    );
    expect(cold.length).toBeGreaterThan(0);
    for (const { temperature, deadly } of cold)
      expect([temperature, deadly]).toEqual(['extreme_cold', 'extreme_cold']);
  });

  // 85 °C at the equator of Hesperus II, and less near its poles.
  it('a mild site of a hot world makes no hot battle', () => {
    const mild = setups(many(convoy, 'Hesperus II')).filter(
      ({ celsius }) => celsius <= 50,
    );
    expect(mild.length).toBeGreaterThan(0);
    for (const { temperature } of mild) expect(temperature).toBe('normal');
  });

  it('a world whose heat nobody recorded gets that of the site', () => {
    const world = 'ec821-387d';
    expect(starMap().planetOn(world, START).celsius).toBeUndefined();
    for (const { site, conditions } of many(convoy, world))
      expect(conditions.temperature).toBe(site!.profile.celsius);
  });
});

it('draws a site any mission map can take', () => {
  expect(SITE_RADIUS).toBe(missionMapRadius(0));
});

it('stays the same whatever the number of units; only the map grows', () => {
  const [battle] = weekly('Terra', 1);
  const at = (units: number) => battleSetup(battle!, units).mapConfig.radius;
  expect([at(4), at(12), at(20)]).toEqual([8, 10, 13]);
});

it('is on in a new campaign and off in one saved without it', () => {
  expect(
    applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY).planetMaps,
  ).toBe(true);
  expect(createDefaultCampaignOptions().planetMaps).toBeUndefined();
  expect(COMBAT_FORCE_OPTIONS.planetMaps).toMatchObject({
    label: 'Planet Maps',
    defaultValue: false,
  });
  expect(
    CAMPAIGN_OPTION_SECTIONS.flatMap(({ options }) => options).find(
      ({ key }) => key === 'planetMaps',
    ),
  ).toMatchObject({ whenAbsent: false });
});
