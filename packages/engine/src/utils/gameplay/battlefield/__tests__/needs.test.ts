/** A battle's needs move the start rows of its map; without them no hex moves. */
import { createHash } from 'node:crypto';

import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { crossingGround, startRowsOf } from '../crossing';
import { newDraft } from '../draft';
import { uneven } from '../evenness';
import {
  battlefieldOf,
  GENERATOR_VERSION,
  generateBattlefield,
} from '../generate';
import { guaranteeFaults } from '../guarantees';
import { openLanes } from '../lanes';
import { TRIAL_SITES, trialSite } from '../trialSites';

const SITE = TRIAL_SITES.valley!.river!;
const WOODED = trialSite('valley', 'river', { woods: 'more', hills: 'usual' });
const TREES: ReadonlySet<TerrainType> = new Set([
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
]);

const hiddenRows = (radius: number) =>
  startRowsOf(hexagonOf(radius), hiddenDeployRow(radius));

it('gives 200 seeds the hexes of before when a battle needs nothing', () => {
  const hexes = Array.from({ length: 200 }, (_, n) => {
    const result = generateBattlefield({ site: SITE, seed: n + 1, radius: 8 });
    return result.ok ? result.battlefield.hexes : null;
  });
  expect(createHash('sha256').update(JSON.stringify(hexes)).digest('hex')).toBe(
    '86b0d1276e7d4a9d68dd0cc0fb28d399b3ac3a811b6c8b14732f381a2ec00104',
  );
});

describe.each([8, 12, 17] as const)(
  'a map for hidden forces, radius %i',
  (radius) => {
    const rows = hiddenRows(radius);

    it('meets the guarantees on their rows in every map of 400 seeds', () => {
      const bad: unknown[] = [];
      const noMap: number[] = [];
      for (let seed = 1; seed <= 400; seed++) {
        const result = generateBattlefield(
          { site: SITE, seed, radius },
          { rows },
        );
        if (!result.ok) {
          noMap.push(seed);
          continue;
        }
        const { hexes } = result.battlefield;
        const faults = guaranteeFaults(hexes, hexagonOf(radius), rows);
        if (faults.length > 0) bad.push({ seed, faults });
      }
      expect(bad).toEqual([]);
      expect(noMap).toEqual([]);
    });

    it('keeps their rows clear and counts the start hexes on them', () => {
      for (let seed = 1; seed <= 10; seed++) {
        const result = generateBattlefield(
          { site: SITE, seed, radius },
          { rows },
        );
        if (!result.ok) throw new Error(`seed ${seed}`);
        const { hexes, figures } = result.battlefield;
        const onRows = hexes.filter(
          ({ coordinate }) => Math.abs(coordinate.r) === rows.south,
        );
        const stoppers = onRows.flatMap(({ features }) =>
          features.filter(
            ({ type, level }) =>
              type === TerrainType.Rough ||
              type === TerrainType.HeavyWoods ||
              (type === TerrainType.Snow && level > 1),
          ),
        );
        expect({ seed, stoppers }).toEqual({ seed, stoppers: [] });
        const { moves } = crossingGround(hexes, hexagonOf(radius), rows);
        expect(figures.startHexes.south.wheeled).toBe(moves.wheeled.room.south);
        expect(figures.startHexes.north.walk).toBe(moves.walk.room.north);
      }
    });
  },
);

it('opens the lanes from one start row of the battle to the other', () => {
  const rows = startRowsOf(hexagonOf(12), 11);
  const draft = newDraft(SITE, hexagonOf(12), new SeededRandom(1), rows);
  openLanes(draft);
  expect(draft.lanes.length).toBeGreaterThan(0);
  for (const lane of draft.lanes) {
    expect(draft.board.r[lane[0]!]).toBe(rows.north);
    expect(draft.board.r[lane.at(-1)!]).toBe(rows.south);
  }
});

it('weighs the sides up to three rows behind the start rows of the battle', () => {
  const hill = (rows?: ReturnType<typeof startRowsOf>) => {
    const draft = newDraft(SITE, hexagonOf(17), new SeededRandom(1), rows);
    for (let i = 0; i < draft.board.count; i++)
      if (draft.board.r[i] === 12) draft.level[i] = 5;
    return uneven(draft);
  };
  expect(hill()).toBe(0);
  expect(hill(startRowsOf(hexagonOf(17), 16))).toBeGreaterThan(0);
});

it('remembers the map of a recipe object for each need apart', () => {
  const recipe = {
    site: SITE,
    seed: 7,
    radius: 12 as BattlefieldRadius,
    generatorVersion: GENERATOR_VERSION,
  };
  const plain = battlefieldOf(recipe, undefined);
  const hidden = battlefieldOf(recipe, { rows: hiddenRows(12) });
  expect(hidden).not.toEqual(plain);
  expect(hidden).toEqual(generateBattlefield(recipe, { rows: hiddenRows(12) }));
  expect(battlefieldOf(recipe, { rows: hiddenRows(12) })).toBe(hidden);
  expect(battlefieldOf(recipe, undefined)).toBe(plain);
});

it.each([
  [8, 7],
  [12, 11],
] as const)(
  'grows no trees on the rows of the battle or behind them, radius %i',
  (radius, row) => {
    const rows = startRowsOf(hexagonOf(radius), row);
    for (let seed = 1; seed <= 5; seed++) {
      const result = generateBattlefield(
        { site: WOODED, seed, radius },
        { rows },
      );
      if (!result.ok) throw new Error(`seed ${seed}`);
      const trees = result.battlefield.hexes.filter(({ features }) =>
        features.some(({ type }) => TREES.has(type)),
      );
      expect(trees.length).toBeGreaterThan(0);
      expect(
        trees.filter(({ coordinate }) => Math.abs(coordinate.r) >= row),
      ).toEqual([]);
    }
  },
);

it('finds a map for hidden forces at radius 8 in more woods', () => {
  const noMap = Array.from({ length: 200 }, (_, n) => n + 1).filter(
    (seed) =>
      !generateBattlefield(
        { site: WOODED, seed, radius: 8 },
        { rows: hiddenRows(8) },
      ).ok,
  );
  expect(noMap).toEqual([]);
});

it('gives the usual rows, said outright, the map without needs', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const request = { site: WOODED, seed, radius: 8 } as const;
    expect(
      generateBattlefield(request, { rows: startRowsOf(hexagonOf(8)) }),
    ).toEqual(generateBattlefield(request));
  }
});
