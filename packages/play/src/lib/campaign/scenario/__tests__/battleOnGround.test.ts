/** A contract battle in another climate than the one it was offered in. */
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';

import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainPreset } from '@/types/encounter';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { battleSiteSchema } from '@/utils/gameplay/battlefield/siteSchema';

import { battleSetup } from '../../encounter/buildEncounterFromScenario';
import { harmfulBattleAir } from '../../readiness/airReadiness';
import { battleOnGround, climatesOf } from '../battleOnGround';
import { SITE_RADIUS } from '../battleSite';

beforeAll(loadStarMap);

const OFFERED = '3025-01-03';

/** A battle on `system` at the first site with these values. */
function battleAt(
  system: string,
  choices: Parameters<typeof siteProfile>[2],
  conditions: IContractBattle['conditions'] = {},
): IContractBattle & { readonly site: IBattleSite } {
  const facts = climateFactsOf(system, new Date(`${OFFERED}T00:00:00.000Z`));
  const profile = siteProfile(facts, 1, choices, SITE_RADIUS);
  return {
    id: 'scn-1',
    forceId: 'lance-1',
    role: CombatRole.PATROL,
    enemy: 'Kurita',
    scenarioType: 'probe',
    conditions: { ...conditions, temperature: profile.celsius },
    strengthPercent: 100,
    offeredOn: OFFERED,
    dueOn: '3025-01-10',
    site: { profile, seed: 4711, siteNumber: 1, generatorVersion: 1 },
  };
}

const terra = (conditions?: IContractBattle['conditions']) =>
  battleAt(
    'terra',
    {
      climate: 'temperate',
      landform: 'hills',
      water: 'none',
      settlement: 'none',
    },
    conditions,
  );

it('is the battle itself on any ground that is not another climate', () => {
  const battle = terra();
  const { site: _site, ...plain } = battle;
  for (const ground of [
    null,
    undefined,
    { terrain: TerrainPreset.Rough },
    { climate: 'temperate' as const },
  ])
    expect(battleOnGround(battle, 'terra', ground)).toEqual({ battle });
  expect(battleOnGround(battle, 'terra', null).battle).toBe(battle);
  expect(
    battleOnGround(plain, 'terra', { climate: 'frozen' as const }).battle,
  ).toBe(plain);
});

it('keeps the landform, water, settlement, number and map number, and leaves the offer alone', () => {
  const battle = terra({ gravity: 0.9, atmosphere: 'thin', light: 'dusk' });
  const before = JSON.stringify(battle);
  const { battle: cold, refused } = battleOnGround(battle, 'terra', {
    climate: 'frozen',
  });
  expect(refused).toBeUndefined();
  const { profile, ...rest } = cold.site!;
  expect(profile).toMatchObject({
    climate: 'frozen',
    landform: 'hills',
    water: 'none',
    settlement: 'none',
  });
  const { profile: _own, ...own } = battle.site;
  expect(rest).toEqual(own);
  expect(battleSiteSchema.safeParse(cold.site).success).toBe(true);
  // Air, gravity and light stay; the heat is that of the new site.
  expect(cold.conditions).toEqual({
    ...battle.conditions,
    temperature: profile.celsius,
  });
  expect(profile.celsius).not.toBe(battle.site.profile.celsius);
  expect(JSON.stringify(battle)).toBe(before);
  // The same climate asked again is the same place.
  expect(battleOnGround(battle, 'terra', { climate: 'frozen' }).battle).toEqual(
    cold,
  );
});

it('asks the air rule with the degrees of the climate chosen', () => {
  // -11 to -30 °C at the equator of Artru, and colder near its poles.
  const facts = climateFactsOf('artru', new Date(OFFERED));
  const number = Array.from({ length: 200 }, (_, at) => at).find((at) => {
    const { celsius, climate } = siteProfile(facts, at, {}, SITE_RADIUS);
    return climate === 'frozen' && celsius < -30;
  })!;
  const base = battleAt('artru', {});
  const battle: IContractBattle = {
    ...base,
    site: {
      ...base.site,
      siteNumber: number,
      profile: {
        ...siteProfile(facts, number, {}, SITE_RADIUS),
        climate: 'cold',
        celsius: 2,
      },
    },
    conditions: { temperature: 2 },
  };
  expect(harmfulBattleAir(battle)).toBeUndefined();
  const { battle: frozen } = battleOnGround(battle, 'artru', {
    climate: 'frozen',
  });
  expect(battleSetup(frozen).mapConfig.conditions).toMatchObject({
    temperature: 'extreme_cold',
  });
  expect(harmfulBattleAir(frozen)?.temperature).toBe('extreme_cold');
});

describe('the weather already drawn', () => {
  it('goes only where the new degrees rule it out, and the player is told', () => {
    const snowy = { weather: 'snow', wind: 'strong' } as const;
    const warm = battleOnGround(terra(snowy), 'terra', { climate: 'tropical' });
    expect(warm.battle.site!.profile.celsius).toBeGreaterThanOrEqual(30);
    expect(warm.battle.conditions).toMatchObject({
      weather: 'clear',
      wind: 'strong',
    });
    expect(warm.weather).toBe('Snow is ruled out by the heat.');
    const cold = battleOnGround(terra(snowy), 'terra', { climate: 'frozen' });
    expect(cold.battle.conditions).toMatchObject(snowy);
    expect(cold.weather).toBeUndefined();
  });

  it('stays where only the air could rule it out: the offer had that air', () => {
    const rain = { weather: 'heavy_rain', atmosphere: 'thin' } as const;
    const { battle } = battleOnGround(terra(rain), 'terra', {
      climate: 'frozen',
    });
    expect(battle.conditions).toMatchObject(rain);
  });
});

it('says why a climate cannot be, and then stays as offered', () => {
  const battle = terra();
  const why = climatesOf(battle, 'terra').find(
    ({ value }) => value === 'airless',
  )!.reason;
  expect(why).toMatch(/\.$/);
  expect(battleOnGround(battle, 'terra', { climate: 'airless' })).toEqual({
    battle,
    refused: why,
  });
  expect(
    battleOnGround(battle, 'No Such System', { climate: 'frozen' }),
  ).toEqual({ battle, refused: expect.stringMatching(/star map/) });
});

it('offers exactly the climates that can be had with the ground of the offer', () => {
  for (const [system, battle] of [
    ['terra', terra()],
    ['terra', battleAt('terra', { water: 'river', landform: 'plain' })],
    ['tharkad', battleAt('tharkad', {})],
  ] as const) {
    const offered = climatesOf(battle, system);
    expect(offered.some(({ reason }) => reason)).toBe(true);
    for (const { value, reason } of offered)
      expect([
        value,
        battleOnGround(battle, system, { climate: value }).refused,
      ]).toEqual([value, reason]);
    expect(
      offered.find(({ value }) => value === battle.site.profile.climate),
    ).toEqual({ value: battle.site.profile.climate });
  }
  expect(climatesOf({ ...terra(), site: undefined }, 'terra')).toEqual([]);
});
