/**
 * The battle sites of the worlds on the committed star map
 * (`battlefield/climate.ts`).
 */
import type {
  IClimateFacts,
  ISiteOption,
} from '@/types/battlefield/SiteOptions';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { LATITUDES, SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { siteOptions, siteProfile } from '@/utils/gameplay/battlefield/climate';
import { CLIMATE_TABLE } from '@/utils/gameplay/battlefield/climateTable';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { canMake } from '@/utils/gameplay/battlefield/pairs';

import { climateFactsOf } from '../climateFacts';
import { loadStarMap, starMap } from '../starMap';

const DATE = new Date('3050-01-01T00:00:00.000Z');
let worlds: IClimateFacts[];

beforeAll(async () => {
  await loadStarMap();
  worlds = starMap()
    .systemsOn(DATE)
    .map(({ id }) => climateFactsOf(id, DATE));
});

/** What the table, the size of the map and nature forbid about a site. */
function wrongWith(
  site: ISiteProfile,
  radius: number,
  facts: IClimateFacts,
): string[] {
  const row = CLIMATE_TABLE[site.climate];
  const { landform, water, settlement, celsius } = site;
  const liquid = water === 'river' || water === 'lake' || water === 'sea';
  const frozen = water.startsWith('frozen_');
  // The sea, being salt, stays open a little below zero.
  const freezes = water === 'sea' ? -5 : 0;
  return [
    !row.landforms[landform] && `${site.climate} has no ${landform}`,
    !row.waters[water] && `${site.climate} has no ${water}`,
    !row.settlements.includes(settlement) && `no ${settlement} there`,
    !canMake(landform, water, settlement) && `cannot make ${landform} ${water}`,
    radius < 8 && /mountains|coast|islands/.test(landform) && 'too small',
    site.airless && water !== 'none' && 'water without air',
    liquid && (celsius >= 100 || celsius < freezes) && `liquid at ${celsius}`,
    frozen && celsius >= 0 && `ice at ${celsius}`,
    (site.vegetation === 0) !== (site.plants === 'none') && 'plants',
    celsius > 50 && site.vegetation > 0 && `plants at ${celsius}`,
    facts.water === 0 &&
      site.groundCover.some(
        ({ terrain }) =>
          terrain === TerrainType.Snow || terrain === TerrainType.Ice,
      ) &&
      'snow without water',
    [site.relief, site.moisture, site.vegetation].some((v) => v < 0 || v > 1) &&
      'a share outside 0 to 1',
  ].filter((fault): fault is string => fault !== false);
}

const faultsOf = (
  of: readonly IClimateFacts[],
  sites: number,
  radius: number,
) =>
  of.flatMap((facts) =>
    Array.from({ length: sites }, (_, i) => i + 1).flatMap((number) =>
      wrongWith(siteProfile(facts, number, {}, radius), radius, facts).map(
        (fault) => `${facts.id} ${number}: ${fault}`,
      ),
    ),
  );

it('gives every world 20 sites the table allows and the generator can make', () => {
  expect(worlds.length).toBeGreaterThan(3000);
  expect(faultsOf(worlds, 20, 12).slice(0, 5)).toEqual([]);
}, 300_000);

it.each([5, 8, 17])(
  'does so on a map of radius %i too',
  (radius) => {
    const every15th = worlds.filter((_, i) => i % 15 === 0).slice(0, 200);
    expect(every15th).toHaveLength(200);
    expect(faultsOf(every15th, 20, radius).slice(0, 5)).toEqual([]);
  },
  300_000,
);

it('builds 300 sites, spread over the climates, without a fault', () => {
  const found = new Map<string, ISiteProfile[]>();
  const full = Math.ceil(300 / SITE_CLIMATES.length);
  for (const facts of worlds)
    for (let number = 1; number <= 3; number++) {
      const site = siteProfile(facts, number, {}, 12);
      const of = found.get(site.climate) ?? [];
      found.set(site.climate, of);
      if (of.length < full) of.push(site);
    }
  // Climates few worlds have are filled up by choice.
  for (const climate of SITE_CLIMATES) {
    const of = found.get(climate) ?? [];
    found.set(climate, of);
    for (let number = 1; of.length < full; number++) {
      const facts = worlds[number % worlds.length]!;
      const entry = siteOptions({}, 12, facts).climate.find(
        ({ value }) => value === climate,
      );
      if (!entry!.reason) of.push(siteProfile(facts, number, { climate }, 12));
    }
  }
  const sites = Array.from(found.values()).flat().slice(0, 300);
  expect(new Set(sites.map((site) => site.climate)).size).toBe(11);
  const failed = sites.flatMap((site, seed) => {
    const made = generateBattlefield({ site, seed, radius: 12 });
    return made.ok
      ? []
      : [`${seed} ${site.climate} ${site.landform} ${site.water}`];
  });
  expect(failed).toEqual([]);
}, 300_000);

it('says a world has none only of what no site of it has', () => {
  const lacking =
    /^(?:No site of this world has (?:an? )?(.+)|This world has no (.+) climate)\.$/;
  const wrong: string[] = [];
  let said = 0;
  for (const facts of worlds.filter((_, i) => i % 60 === 0).slice(0, 50)) {
    const alone = siteOptions({}, 12, facts);
    const refusedAlone = new Set(
      (Object.values(alone) as ISiteOption<string>[][]).flatMap((list) =>
        list.filter((e) => e.reason).map((e) => e.value),
      ),
    );
    const given = [
      ...alone.climate.map((e) => ({ climate: e.value })),
      ...alone.landform.map((e) => ({ landform: e.value })),
      ...alone.water.map((e) => ({ water: e.value })),
      ...LATITUDES.map((latitude) => ({ latitude })),
    ];
    for (const choices of given)
      for (const [dimension, list] of Object.entries(
        siteOptions(choices, 12, facts),
      ))
        for (const { value, reason } of list) {
          const found = reason && lacking.exec(reason);
          if (!found) continue;
          said++;
          const word = (found[1] ?? found[2])!.replaceAll(' ', '_');
          // The sentence names the entry asked for, or an earlier choice.
          if (!refusedAlone.has(word))
            wrong.push(
              `${facts.id} ${JSON.stringify(choices)} ${dimension} ${value}: ${reason}`,
            );
        }
  }
  expect(said).toBeGreaterThan(0);
  expect(wrong.slice(0, 5)).toEqual([]);
}, 300_000);

/** Climate, landform, water, settlement, °C, relief, moisture and vegetation. */
const brief = (s: ISiteProfile) =>
  `${s.climate} ${s.landform} ${s.water} ${s.settlement} ${s.celsius} ${s.relief} ${s.moisture} ${s.vegetation}`;

it('keeps the first site of 12 known worlds', () => {
  const of = (id: string) =>
    brief(siteProfile(climateFactsOf(id, DATE), 1, {}, 12));
  expect({
    terra: of('terra'),
    tharkad: of('tharkad'),
    sian: of('sian'),
    luthien: of('luthien'),
    'new-avalon': of('new-avalon'),
    atreus: of('atreus'),
    galatea: of('galatea'),
    'hot-springs': of('hot-springs'),
    'solaris-vii': of('solaris-vii'),
    airless: of('dark-nebula'),
    toxic: of('ankaa'),
    desert: of('cohagen'),
  }).toMatchInlineSnapshot(`
{
  "airless": "airless crater_field none none 2 0.45 0 0",
  "atreus": "tropical plain river none 43 0.17 0.62 0.27",
  "desert": "desert hills dry_bed town 18 0.4 0.03 0.01",
  "galatea": "tropical plain river town 35 0.03 0.65 0.36",
  "hot-springs": "tropical plain river farmland 26 0.08 0.58 0.41",
  "luthien": "dry coast sea none 26 0.23 0.28 0.02",
  "new-avalon": "temperate coast sea none 25 0.21 0.41 0.19",
  "sian": "frozen mountains none none -10 0.81 0.66 0.04",
  "solaris-vii": "cold coast sea none 4 0.31 0.38 0.17",
  "terra": "wet coast sea none 11 0.23 0.83 0.27",
  "tharkad": "cold plain frozen_river town -1 0.12 0.87 0.2",
  "toxic": "toxic mountains none none 43 0.76 0.38 0",
}
`);
});
