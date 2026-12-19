/**
 * The body recipes against the installed pack, the gallery and the stock
 * rosters. No prints.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';

import type {
  IMiniatureAsset,
  IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';

import { assetId, PROFILES, readBodyRecipes } from '../mounts/bodies';
import { sourceErrors, stockErrors, stockRoster } from '../mounts/checks';
import {
  parseMountRecipe,
  rosterErrors,
  type IMountRecipe,
} from '../mounts/contract';

// jsdom has `window`, so the equipment reader would fetch. Read the files.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync(
          jest
            .requireActual<typeof import('node:path')>('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));
jest.setTimeout(60_000);

const installed: { models: (IMiniatureAsset & { mountTrial: IMountTrial })[] } =
  JSON.parse(readFileSync('public/miniature-mounts/manifest.json', 'utf8'));
const recipes = readBodyRecipes();
const clone = (r: IMountRecipe) =>
  JSON.parse(JSON.stringify(r)) as IMountRecipe;
const byId = (id: string) => recipes.find((r) => r.body.id === id)!;

it('reads every body in pack order with its source identity', () => {
  expect(recipes.map((r) => r.body.id)).toEqual([
    'panther-alley-cat-1',
    'wasp-wsp-1l',
    'catapult-cplt-c1',
    'catapult-cplt-c3',
    'catapult-cplt-k3',
  ]);
  expect(
    recipes.map((r) => [r.body.source.shells, r.body.source.forward]),
  ).toEqual([
    [9, '-y'],
    [21, '-y'],
    [69, '+x'],
    [72, '+x'],
    [65, '+x'],
  ]);
  for (const r of recipes) expect(sourceErrors(r)).toEqual([]);
});

it('approves exactly the installed models, in manifest order, with the same digests', () => {
  const approved = recipes.flatMap((r) =>
    r.approvals.map((a) => ({
      id: assetId(r, a.label),
      name: a.name,
      mountTrial: {
        stockId: a.stockId,
        baseId: r.body.id,
        rosterHash: a.rosterHash,
        surfaceHashes: a.surfaceHashes,
      },
      board: a.board,
      studio: a.studio,
      thumbnail: a.thumbnail,
    })),
  );
  expect(approved).toEqual(
    installed.models.map(
      ({ id, name, mountTrial, board, studio, thumbnail }) => ({
        id,
        name,
        mountTrial,
        board,
        studio,
        thumbnail,
      }),
    ),
  );
});

it('replaces every arm weapon once and retains every other stock weapon', async () => {
  for (const r of recipes)
    for (const a of r.assemblies)
      expect(
        stockErrors(r, a, await stockRoster(a.stockId, r.body.tonnage)),
      ).toEqual([]);
});

it('rejects a changed roster signature', async () => {
  const r = clone(byId('panther-alley-cat-1'));
  (r.approvals[1] as { rosterHash: string }).rosterHash = 'f'.repeat(64);
  const a = r.assemblies[1];
  expect(
    stockErrors(r, a, await stockRoster(a.stockId, 35)).join('\n'),
  ).toMatch(/Approval 8z: weapon roster changed since review/);
});

it('rejects a changed source hash', () => {
  const r = clone(byId('wasp-wsp-1l'));
  (r.body.source as { sha256: string }).sha256 = '0'.repeat(64);
  expect(sourceErrors(r)).toEqual(['wasp-wsp-1l: changed source hash']);
});

it('rejects a partial fit and an unaccounted weapon', async () => {
  const r = clone(byId('wasp-wsp-1l'));
  const twin = r.assemblies[2];
  const roster = await stockRoster(twin.stockId, 20);
  const partial = {
    ...twin,
    occupants: [
      {
        seat: 'right-elbow',
        module: 'laser.er.s2',
        mountIds: ['wasp-wsp-3s-er-medium-laser-1'],
      },
    ],
    retained: ['wasp-wsp-3s-er-medium-laser-2'],
  } as IMountRecipe['assemblies'][number];
  expect(rosterErrors(r, partial, roster.weapons).join('\n')).toMatch(
    /partial fit, wasp-wsp-3s-er-medium-laser-2 stays at a replaced location/,
  );
  const missing = {
    ...partial,
    retained: [],
  } as IMountRecipe['assemblies'][number];
  expect(rosterErrors(r, missing, roster.weapons).join('\n')).toMatch(
    /wasp-wsp-3s-er-medium-laser-2 is unaccounted for/,
  );
});

it('keeps the two Butterbee racks per pod in a divided face', () => {
  const c1 = byId('catapult-cplt-c1');
  const face = c1.carriers.find((c) => c.id === 'srm6-split-face')!
    .primitives[0];
  expect(face).toMatchObject({
    kind: 'face',
    openings: 12,
    columns: 4,
    split: true,
  });
  const r = clone(c1);
  (r.carriers[1].primitives[0] as { openings: number }).openings = 15;
  expect(() => parseMountRecipe(r, PROFILES)).toThrow(
    /15 openings do not fit 2 × missile\.srm\.s1\.r6/,
  );
});
