/** What makes farmland, how fields are laid, and those at the edge of a town. */
import type { Settlement } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { siteOptions, siteProfile } from '../climate';
import { CLIMATE_TABLE } from '../climateTable';
import { stepsOn } from '../crossing';
import { hexesOf, newDraft, range } from '../draft';
import { generateBattlefield } from '../generate';
import { layOutSettlement } from '../settlement';
import { LEAST_FARMS } from '../settlement/farms';
import { layFields } from '../settlement/fields';
import { layRoad } from '../settlement/roads';
import { Use, newWork } from '../settlement/site';
import { countryWrongs, cropShare, cropsOf } from './countryRules';
import { type ITownMap, madeMap, readTown, TOWN_SITES } from './townMap';
import { TRIAL_SITES } from './trialSites';

const PLAIN = { ...TRIAL_SITES.plain!.none!, settlement: 'farmland' } as const;
const seeds = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

/** Barns: the buildings of two hexes. Every farm has one. */
const barns = ({ buildings }: ITownMap): number =>
  Array.from(buildings.values()).filter((cells) => cells.length === 2).length;

it('has three farms or more, each a house and a barn', () => {
  for (const site of TOWN_SITES)
    for (const seed of seeds(6)) {
      const map = readTown(
        madeMap({ ...site, settlement: 'farmland' }, seed, 8),
      );
      expect(barns(map)).toBeGreaterThanOrEqual(LEAST_FARMS);
      expect(map.buildings.size).toBe(2 * barns(map));
    }
});

it('drains marsh for a yard where too few farms find dry ground', () => {
  for (const [landform, water] of [
    ['plain', 'lake'],
    ['hills', 'river'],
  ] as const)
    for (const seed of seeds(9)) {
      const site = siteProfile(
        undefined,
        seed,
        { climate: 'wet', landform, water, settlement: 'farmland' },
        8,
      );
      const made = madeMap(site, seed, 8);
      expect(made.settlementDropped).toBe(false);
      expect(countryWrongs(made)).toEqual([]);
    }
});

/** Means of 400 seeds: 0.30 farmland, 0.13 village, 0.08 town. */
const SHARES = { farmland: 0.25, village: [0.095, 0.16], town: [0.055, 0.095] };

describe('the share of fields', () => {
  const mean = (settlement: Settlement) =>
    seeds(60).reduce(
      (sum, seed) =>
        sum + cropShare(readTown(madeMap({ ...PLAIN, settlement }, seed, 12))),
      0,
    ) / 60;

  it('is largest in farmland, smaller round a village and least at a town', () => {
    const [farmland, village, town] = (
      ['farmland', 'village', 'town'] as const
    ).map(mean);
    expect(farmland).toBeGreaterThan(SHARES.farmland);
    expect(village).toBeGreaterThan(SHARES.village[0]!);
    expect(village).toBeLessThan(SHARES.village[1]!);
    expect(town).toBeGreaterThan(SHARES.town[0]!);
    expect(town).toBeLessThan(SHARES.town[1]!);
  });
});

it('has round fields on every map where it is dry', () => {
  for (const seed of seeds(12)) {
    const site = siteProfile(
      undefined,
      seed,
      { climate: 'dry', landform: 'plain', settlement: 'farmland' },
      12,
    );
    const fields = cropsOf(readTown(madeMap(site, seed, 12)));
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) {
      expect(field.length).toBeGreaterThanOrEqual(14);
      expect(field.length).toBeLessThanOrEqual(19);
    }
  }
});

it('leaves a town on a small map without fields, and gives a large one sound ones', () => {
  const town = { ...PLAIN, settlement: 'town' } as const;
  for (const seed of seeds(10))
    expect(cropShare(readTown(madeMap(town, seed, 8)))).toBe(0);
  const wrong = TOWN_SITES.flatMap((site) =>
    seeds(4).flatMap((seed) =>
      countryWrongs(madeMap({ ...site, settlement: 'town' }, seed, 12)).filter(
        (what) => what.startsWith('field') || what.startsWith('tank'),
      ),
    ),
  );
  expect(wrong).toEqual([]);
});

it('lets wheels drive through a crop as over clear ground', () => {
  const made = madeMap(PLAIN, 1, 12);
  const map = readTown(made);
  const steps = stepsOn(made.hexes, hexagonOf(12), 'wheeled');
  let asked = 0;
  for (const field of cropsOf(map))
    for (const i of field)
      for (let k = 0; k < 6; k++) {
        const n = map.board.beside[i * 6 + k]!;
        if (!field.includes(n) || map.level[n] !== map.level[i]) continue;
        asked++;
        expect(steps[i * 6 + k]).toBe(1);
      }
  expect(asked).toBeGreaterThan(100);
});

it('is offered only where food grows, and not on the smallest map', () => {
  for (const climate of SITE_CLIMATES) {
    const grown = CLIMATE_TABLE[climate].settlements.includes('farmland');
    expect(grown).toBe(
      ['dry', 'tropical', 'wet', 'temperate'].includes(climate),
    );
    const reason = (radius: 5 | 8) =>
      siteOptions({ climate }, radius).settlement.find(
        ({ value }) => value === 'farmland',
      )!.reason;
    if (grown) expect(reason(8)).toBeUndefined();
    else expect(reason(8)).toMatch(/has no farmland/);
    expect(reason(5)).toBeDefined();
  }
  expect(
    siteOptions({}, 5).settlement.find((o) => o.value === 'farmland')!.reason,
  ).toBe('Farmland needs a map of radius 8 or more.');
  expect(
    generateBattlefield({ site: PLAIN, seed: 1, radius: 5 }),
  ).toMatchObject({
    ok: false,
    faults: [{ text: 'Farmland needs a map of radius 8 or more.' }],
  });
});

describe('laying fields', () => {
  const everywhere = {
    may: () => true,
    share: 1,
    fallow: 0,
    orchards: 0,
    wide: [4],
    long: [5],
  };
  const workOn = (site: Parameters<typeof newDraft>[0] = PLAIN) =>
    newWork(
      newDraft(site, hexagonOf(8), new SeededRandom(1)),
      new SeededRandom(1),
    );

  it('goes round roads, water, dry beds, start rows and what is built', () => {
    const work = workOn();
    const { board, depth, bed, built } = work.draft;
    const line = (q: number) =>
      Array.from({ length: 9 }, (_, k) => board.at(q, k - 4));
    layRoad(work, line(0), 3);
    for (const i of line(3)) depth[i] = 1;
    for (const i of line(-3)) bed[i] = 1;
    layFields(work, everywhere);
    const fields = Array.from(built)
      .filter(([, [f]]) => f!.type === TerrainType.PlantedField)
      .map(([i]) => i);
    expect(fields.length).toBeGreaterThan(30);
    for (const i of [...line(0), ...line(3), ...line(-3)])
      expect(fields).not.toContain(i);
    for (const i of fields) expect(Math.abs(board.r[i]!)).not.toBe(5);
  });

  it('lays none on frozen ground, under a seal or without air', () => {
    for (const change of [
      { style: 'frozen' },
      { style: 'sealed' },
      { airless: true },
    ] as const) {
      const work = workOn({ ...PLAIN, ...change });
      layFields(work, everywhere);
      expect(work.use.includes(Use.Field)).toBe(false);
    }
  });

  it('plants orchards only off the lanes of wheels and away from the start rows', () => {
    const work = workOn();
    const { board, lanes, built } = work.draft;
    lanes.push(Array.from({ length: 11 }, (_, k) => board.at(1, k - 5)));
    layFields(work, { ...everywhere, share: 0, orchards: 1 });
    const trees = Array.from(built.keys());
    expect(trees.length).toBeGreaterThan(15);
    for (const i of trees) {
      expect(lanes[0]).not.toContain(i);
      expect(Math.abs(Math.abs(board.r[i]!) - 5)).toBeGreaterThan(2);
    }
  });

  it('plants no orchard that leaves wheels at a start row in a pocket', () => {
    let trees = 0;
    for (const seed of seeds(12)) {
      const work = newWork(
        newDraft(PLAIN, hexagonOf(8), new SeededRandom(seed)),
        new SeededRandom(seed),
      );
      const { board, depth, built } = work.draft;
      // Water but for one strip, three hexes wide, that leads across.
      for (const i of range(board.count))
        if (Math.abs(board.q[i]!) > 1) depth[i] = 2;
      layFields(work, { ...everywhere, share: 0, orchards: 1 });
      trees += built.size;
      const steps = stepsOn(hexesOf(work.draft), board.size, 'wheeled');
      for (const q of [-1, 0, 1]) {
        const reached = new Set([board.at(q, 5)]);
        for (const i of reached)
          for (let k = 0; k < 6; k++)
            if (steps[i * 6 + k]) reached.add(board.beside[i * 6 + k]!);
        expect(reached.size).toBeGreaterThanOrEqual(20);
      }
    }
    expect(trees).toBeGreaterThan(10);
  });
});

it('throws for farmland under a seal and says when there is no room', () => {
  const sealed = newDraft(
    { ...PLAIN, style: 'sealed' },
    hexagonOf(8),
    new SeededRandom(1),
  );
  expect(() => layOutSettlement(newWork(sealed, new SeededRandom(1)))).toThrow(
    RangeError,
  );
  const taken = newWork(
    newDraft(PLAIN, hexagonOf(8), new SeededRandom(1)),
    new SeededRandom(1),
  );
  for (const i of range(taken.draft.board.count)) taken.draft.built.set(i, []);
  expect(layOutSettlement(taken)).toContainEqual({
    guarantee: 'settlement',
    text: 'The farmland has 0 of 3 farms.',
  });
});
