/**
 * Computer battles on a map, fought with units of the published catalog.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';

import type { QuickResolveWorkerMessage } from '@/lib/encounters/quickResolve.worker';
import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { playRunsInWorker } from '@/lib/encounters/playRunsInWorker';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { playRun } from '@/simulation/QuickResolveService';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';

import { fightMap } from '../mapBattles';

installCatalogJsonReader(async (sitePath) =>
  JSON.parse(readFileSync(join(process.cwd(), 'public', sitePath), 'utf8')),
);

/** Ground that stands in for the generated one, when a test sets it. */
let mockHexes: readonly IHexTerrain[] | undefined;
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const real = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...real,
    battlefieldOf: (recipe: IBattlefieldRecipe) =>
      mockHexes
        ? { ok: true, battlefield: { recipe, hexes: mockHexes } }
        : real.battlefieldOf(recipe, undefined),
  };
});

const recipe: IBattlefieldRecipe = {
  site: trialSite('plain', 'none', { woods: 'usual', hills: 'usual' }),
  seed: 4,
  radius: 5,
  generatorVersion: GENERATOR_VERSION,
};
const unit = (unitId: string): ISkirmishUnitSelection => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1,
  pilot: null,
});
const ATLAS = unit('atlas-as7-d');
const LOCUST = unit('locust-lct-1v');
const HUNCHBACK = unit('hunchback-hbk-4g');
const UNEQUAL = { player: [ATLAS], opponent: [LOCUST] };

afterEach(() => {
  mockHexes = undefined;
});

it('counts wins by end, the forces changing ends halfway', async () => {
  const result = await fightMap(recipe, UNEQUAL, 20, { seed: 1 });
  expect(result).toMatchObject({ battles: 20, stopped: 0 });
  // The Atlas wins from either end.
  expect(result.yourWins).toBeGreaterThanOrEqual(18);
  expect(Math.abs(result.southWins - result.northWins)).toBeLessThanOrEqual(2);
  expect(result.southWins + result.northWins + result.draws).toBe(20);
  expect(result.medianTurns).toBeGreaterThan(0);
}, 120_000);

it('fights on a long map', async () => {
  const long: IBattlefieldRecipe = {
    ...recipe,
    site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
    radius: 19,
    halfWidth: 11,
  };
  const result = await fightMap(long, UNEQUAL, 2, { seed: 1 });
  expect(result).toMatchObject({ battles: 2, stopped: 0 });
}, 120_000);

it('lets the end lose that is shut in by deep water', async () => {
  // Flat open ground, even without the water.
  const duel = { player: [HUNCHBACK], opponent: [HUNCHBACK] };
  mockHexes = flat(recipe.radius);
  const even = await fightMap(recipe, duel, 20, { seed: 1 });
  expect(Math.abs(even.southWins - even.northWins)).toBeLessThanOrEqual(4);
  // Two rows of water of depth 3 shut the south units in behind them.
  mockHexes = flat(recipe.radius, 2.5);
  const boxed = await fightMap(recipe, duel, 20, { seed: 1 });
  expect(boxed.northWins).toBeGreaterThanOrEqual(2 * boxed.southWins);
}, 120_000);

it('gives an equal result again, and the same one from the worker', async () => {
  const forces = { player: [ATLAS], opponent: [HUNCHBACK] };
  const here = await fightMap(recipe, forces, 6, { seed: 9 });
  expect(await fightMap(recipe, forces, 6, { seed: 9 })).toEqual(here);
  const before = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: CopyingWorker,
  });
  try {
    const there = await fightMap(recipe, forces, 6, {
      seed: 9,
      playRuns: playRunsInWorker,
    });
    expect(CopyingWorker.played).toBe(6);
    expect(there).toEqual(here);
  } finally {
    if (before) Object.defineProperty(globalThis, 'Worker', before);
    else delete (globalThis as { Worker?: unknown }).Worker;
  }
}, 120_000);

it('gives battle number n the seed plus n, over both halves', async () => {
  const seeds: number[] = [];
  await fightMap(recipe, UNEQUAL, 6, {
    seed: 40,
    playRuns: async function* ({ baseSeed, runs }) {
      for (let runIndex = 0; runIndex < runs; runIndex++) {
        seeds.push(baseSeed + runIndex);
        yield { runIndex, seed: 1, durationMs: 1, error: 'not played' };
      }
    },
  });
  expect(seeds).toEqual([40, 41, 42, 43, 44, 45]);
});

it('gives what was fought when it is cancelled', async () => {
  const abort = new AbortController();
  const told: number[] = [];
  const result = await fightMap(recipe, UNEQUAL, 100, {
    seed: 1,
    signal: abort.signal,
    onProgress: (done) => {
      told.push(done);
      if (done === 3) abort.abort();
    },
  });
  expect(told).toEqual([1, 2, 3]);
  expect(result.battles).toBe(3);
}, 120_000);

it('counts a battle that throws apart, not as a draw', async () => {
  const result = await fightMap(recipe, UNEQUAL, 4, {
    seed: 1,
    playRuns: async function* ({ runs }) {
      for (let runIndex = 0; runIndex < runs; runIndex++)
        yield { runIndex, seed: 1, durationMs: 1, error: 'broke' };
    },
  });
  expect(result).toMatchObject({
    battles: 4,
    stopped: 4,
    draws: 0,
    northWins: 0,
    southWins: 0,
    medianTurns: 0,
  });
});

it('refuses an odd number of battles', async () => {
  await expect(fightMap(recipe, UNEQUAL, 3, { seed: 1 })).rejects.toThrow(
    'even',
  );
});

/** Answers each run as the battle worker does, from a copy of its battle. */
class CopyingWorker {
  static played = 0;
  onmessage?: (event: { data: IBatchOutcome }) => void;
  private batch!: Extract<QuickResolveWorkerMessage, { baseSeed: number }>;
  postMessage(message: QuickResolveWorkerMessage) {
    if (typeof message !== 'number') {
      // A structured clone, as the browser's postMessage makes.
      this.batch = deserialize(serialize(message)) as typeof this.batch;
      return;
    }
    setTimeout(() => {
      CopyingWorker.played += 1;
      this.onmessage?.({
        data: playRun(this.batch.battle, this.batch.baseSeed, message),
      });
    }, 0);
  }
  terminate() {}
}

/** Flat clear ground, with `band` rows of deep water south of the middle. */
function flat(radius: number, band = 0): IHexTerrain[] {
  const hexes: IHexTerrain[] = [];
  for (let q = -radius; q <= radius; q++)
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const row = r + q / 2;
      hexes.push({
        coordinate: { q, r },
        elevation: 0,
        features:
          row > 0 && row <= band
            ? [{ type: TerrainType.Water, level: 3 }]
            : [{ type: TerrainType.Clear, level: 1 }],
      });
    }
  return hexes;
}
