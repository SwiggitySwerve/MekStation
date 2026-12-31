/** A battle's needs move the start rows of its map; without them no hex moves. */
import { createHash } from 'node:crypto';

import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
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
import { TRIAL_SITES } from '../trialSites';

const SITE = TRIAL_SITES.valley!.river!;

const hiddenRows = (radius: number) =>
  startRowsOf(radius, hiddenDeployRow(radius));

it('gives 200 seeds the hexes of before when a battle needs nothing', () => {
  const hexes = Array.from({ length: 200 }, (_, n) => {
    const result = generateBattlefield({ site: SITE, seed: n + 1, radius: 8 });
    return result.ok ? result.battlefield.hexes : null;
  });
  expect(createHash('sha256').update(JSON.stringify(hexes)).digest('hex')).toBe(
    '86b0d1276e7d4a9d68dd0cc0fb28d399b3ac3a811b6c8b14732f381a2ec00104',
  );
});

// The two rows of a side at radius 8 have 19 hexes, of which 12 are needed:
// seed 15 finds no map in its tries. The guarantee stays as it is.
describe.each([
  [8, [15]],
  [12, []],
  [17, []],
] as const)('a map for hidden forces, radius %i', (radius, without) => {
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
      const faults = guaranteeFaults(hexes, radius, rows);
      if (faults.length > 0) bad.push({ seed, faults });
    }
    expect(bad).toEqual([]);
    expect(noMap).toEqual(without);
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
      const { moves } = crossingGround(hexes, radius, rows);
      expect(figures.startHexes.south.wheeled).toBe(moves.wheeled.room.south);
      expect(figures.startHexes.north.walk).toBe(moves.walk.room.north);
    }
  });
});

it('opens the lanes from one start row of the battle to the other', () => {
  const rows = startRowsOf(12, 11);
  const draft = newDraft(SITE, 12, new SeededRandom(1), rows);
  openLanes(draft);
  expect(draft.lanes.length).toBeGreaterThan(0);
  for (const lane of draft.lanes) {
    expect(draft.board.r[lane[0]!]).toBe(rows.north);
    expect(draft.board.r[lane.at(-1)!]).toBe(rows.south);
  }
});

it('weighs the sides up to three rows behind the start rows of the battle', () => {
  const hill = (rows?: ReturnType<typeof startRowsOf>) => {
    const draft = newDraft(SITE, 17, new SeededRandom(1), rows);
    for (let i = 0; i < draft.board.count; i++)
      if (draft.board.r[i] === 12) draft.level[i] = 5;
    return uneven(draft);
  };
  expect(hill()).toBe(0);
  expect(hill(startRowsOf(17, 16))).toBeGreaterThan(0);
});

it('remembers the map of a recipe object for each need apart', () => {
  const recipe = {
    site: SITE,
    seed: 7,
    radius: 12 as BattlefieldRadius,
    generatorVersion: GENERATOR_VERSION,
  };
  const plain = battlefieldOf(recipe);
  const hidden = battlefieldOf(recipe, { rows: hiddenRows(12) });
  expect(hidden).not.toEqual(plain);
  expect(hidden).toEqual(generateBattlefield(recipe, { rows: hiddenRows(12) }));
  expect(battlefieldOf(recipe, { rows: hiddenRows(12) })).toBe(hidden);
  expect(battlefieldOf(recipe)).toBe(plain);
});
