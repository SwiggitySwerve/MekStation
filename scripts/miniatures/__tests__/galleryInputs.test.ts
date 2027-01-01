import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IMiniatureAsset,
  IMiniatureBody,
  IMiniaturePack,
  IMountManifest,
} from '@/components/gameplay/miniatureAssets/pack';

import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';

import { encodeMiniature } from '../encode';
import {
  checkedGalleryJobs,
  galleryQueue,
  readGalleryJobs,
  readGalleryLevel,
} from '../gallery/inputs';
import { readBodyRecipes } from '../mounts/bodies';
import { digest } from '../preview';
import { readRecipes } from '../recipes';

const id = 'artist-a';
const bytes = encodeMiniature(
  [
    {
      group: MechPartGroup.Lower,
      material: MechPartMaterial.Armor,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    },
  ],
  { id, sourceHash: 'b'.repeat(64), level: 'board', credit: 'Test' },
);
const geometry = { ...digest(bytes), triangles: 1 };
const asset: IMiniatureAsset = {
  id,
  name: 'Artist',
  source: 'listing',
  sourceHash: 'b'.repeat(64),
  original: 'test.stl',
  board: geometry,
  studio: geometry,
  thumbnail: digest(bytes),
};
const body: IMiniatureBody = {
  referenceId: 'chassis-a',
  chassis: 'A',
  tonnage: 45,
  variantIds: ['chassis-a', 'chassis-b'],
  defaultModel: id,
  models: [{ ...asset, id: 'other' }, asset],
};
const other: IMiniatureBody = {
  ...body,
  referenceId: 'chassis-c',
  chassis: 'C',
  variantIds: ['chassis-c'],
  defaultModel: 'artist-c',
  models: [{ ...asset, id: 'artist-c' }],
};
const entries = [body, other].map((b) => ({
  id: b.referenceId,
  chassis: b.chassis,
  tonnage: b.tonnage,
  variant: 'a',
  variants: b.variantIds,
  variantIds: b.variantIds,
}));

describe('gallery preparation inventory', () => {
  it('only accepts distinct unarmed stock IDs assigned to this body', () => {
    for (const invalid of [
      'wrong-chassis-a-suffix',
      ['chassis-a', 'chassis-a'],
      ['chassis-c'],
      null,
      [17],
    ]) {
      const bad = { ...body, emptyRosterIds: invalid as readonly string[] };
      expect(() => galleryQueue([bad], [], entries)).toThrow(/chassis-a/);
    }
    const valid = { ...body, emptyRosterIds: ['chassis-b'] };
    expect(galleryQueue([valid], [], entries)[0].body).toEqual(valid);
  });

  it('groups all variants once and preserves a whole body even if just one variant has an approved mount', () => {
    const result = galleryQueue([body, other], ['chassis-c'], entries);
    expect(
      result.map((r) => [r.body.referenceId, r.asset.id, r.body.variantIds]),
    ).toEqual([['chassis-a', id, body.variantIds]]);
    expect(
      galleryQueue([body, other], ['chassis-b'], entries).map(
        (r) => r.asset.id,
      ),
    ).toEqual(['artist-c']);
  });

  it('rejects a stale catalog, missing appearances, cross-chassis designs and unknown selections', () => {
    expect(() =>
      galleryQueue([{ ...body, variantIds: ['chassis-a'] }], [], entries),
    ).toThrow(/chassis-a/);
    expect(() => galleryQueue([body, body], [], entries)).toThrow(/chassis-a/);
    expect(() => galleryQueue([{ ...body, tonnage: 55 }], [], entries)).toThrow(
      /chassis-a/,
    );
    expect(() =>
      galleryQueue([{ ...body, defaultModel: 'nope' }], [], entries),
    ).toThrow(/nope/);
    expect(() =>
      galleryQueue(
        [{ ...body, models: [{ ...asset, designId: 'chassis-c' }] }],
        [],
        entries,
      ),
    ).toThrow(/chassis-c/);
    expect(() => galleryQueue([body], ['bad-id'], entries)).toThrow(/bad-id/);
    expect(() => galleryQueue([body], [], entries, ['typo'])).toThrow(/typo/);
    expect(() =>
      galleryQueue([body], ['chassis-a'], entries, ['chassis-a']),
    ).toThrow(/chassis-a/);
    expect(
      galleryQueue([body, other], [], entries, ['chassis-c', 'chassis-a']).map(
        (row) => row.body.referenceId,
      ),
    ).toEqual(['chassis-a', 'chassis-c']);
  });
  it('rejects ambiguous catalog assignments, duplicate approvals and malformed alternatives before selection', () => {
    expect(() => galleryQueue([body], [], [...entries, entries[0]])).toThrow(
      /chassis-a/,
    );
    expect(() =>
      galleryQueue(
        [body],
        [],
        [entries[0], { ...entries[1], variantIds: ['chassis-b', 'chassis-c'] }],
      ),
    ).toThrow(/chassis-b/);
    expect(() =>
      galleryQueue([body], ['chassis-b', 'chassis-b'], entries),
    ).toThrow(/chassis-b/);
    const alternate = { ...asset, id: 'other', designId: 'chassis-c' };
    expect(() =>
      galleryQueue([{ ...body, models: [asset, alternate] }], [], entries),
    ).toThrow(/chassis-c/);
  });
});

describe('published gallery and reviewed mount metadata', () => {
  const gallery: IMiniaturePack = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  );
  const mounts: IMountManifest = JSON.parse(
    readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
  );
  const inventory = {
    gallery,
    mounts,
    entries: workshopEntries(),
    recipes: readRecipes(),
    bodyRecipes: readBodyRecipes(),
  };
  const prepared = inventory.bodyRecipes.find((r) => r.approvals.length)!;
  const first = mounts.models[0];
  const trial = first.mountTrial!;
  const withMounts = (models: readonly IMiniatureAsset[]) =>
    checkedGalleryJobs({ ...inventory, mounts: { ...mounts, models } });
  const withBody = (replacement: IMiniatureBody) =>
    checkedGalleryJobs(
      {
        ...inventory,
        gallery: {
          ...gallery,
          bodies: gallery.bodies.map((b) =>
            b.referenceId === replacement.referenceId ? replacement : b,
          ),
        },
      },
      ['antlion-lk-3d'],
    );

  it('loads every unprepared Workshop group once and scopes work without requiring any mesh downloads', () => {
    const { jobs } = readGalleryJobs([]);
    const reviewed = new Set(
      inventory.bodyRecipes
        .filter((r) => r.approvals.length)
        .map((r) => r.body.referenceId),
    );
    const pending = gallery.bodies.filter((b) => !reviewed.has(b.referenceId));
    expect(jobs.map((j) => j.body.referenceId)).toEqual(
      pending.map((b) => b.referenceId),
    );
    const stock = jobs.flatMap((j) => j.body.variantIds);
    expect(new Set(stock).size).toBe(stock.length);
    expect(
      readGalleryJobs(['antlion-lk-3d']).jobs.map((j) => j.body.referenceId),
    ).toEqual(['antlion-lk-3d']);
  });
  it('keeps print preparation independent of the in-game armor default', () => {
    const expected = new Map([
      ['clint-clnt-1-2r', 'clint-clnt-2-3t'],
      ['pouncer-prime', 'pouncer-prime'],
      ['shadow-hawk-shd-2h', 'shadow-hawk-original'],
    ]);
    const { jobs, recipes } = readGalleryJobs([...expected.keys()]);
    expect(jobs).toHaveLength(expected.size);
    for (const { body, asset } of jobs) {
      const id = expected.get(body.referenceId);
      expect(asset.id).toBe(id);
      expect(body.defaultModel).toBe(id);
      expect(
        body.models.filter((m) => !!m.armorHash !== !!asset.armorHash),
      ).toEqual([]);
      const rows = recipes.filter((r) => r.referenceId === body.referenceId);
      expect(rows.flatMap((r) => (r.default ? [r.default] : []))).toEqual([id]);
      expect(rows.flatMap((r) => r.models.map((m) => m.id)).sort()).toEqual(
        body.models.map((m) => m.id).sort(),
      );
    }
    expect(
      gallery.bodies.find((b) => b.referenceId === 'pouncer-prime')
        ?.defaultModel,
    ).toBe('pouncer-original');
  });

  // @spec docs/miniature-weapon-mounts.md
  it('uses the selected stock print when an unlabelled fallback is out of scope', () => {
    const id = 'hellstar-unknown';
    const { jobs, recipes } = readGalleryJobs([], [id]);
    expect(jobs).toHaveLength(1);
    const { body, asset } = jobs[0];
    expect(asset.id).toBe('hellstar-standard');
    expect(asset.designId).toBe(id);
    expect(body.defaultModel).toBe(asset.id);
    expect(body.variantIds).toEqual([id]);
    expect(body.models).toEqual([asset]);
    expect(
      recipes
        .filter((r) => r.referenceId === body.referenceId && r.default)
        .map((r) => r.default),
    ).toEqual([asset.id]);
    expect(
      gallery.bodies.find((b) => b.referenceId === body.referenceId)
        ?.defaultModel,
    ).toBe('hellstar-original');
  });

  it('rejects an altered armor plan even outside the selected group', () => {
    const b = gallery.bodies.find((b) => b.referenceId === 'atlas-as7-d')!;
    expect(() =>
      withBody({
        ...b,
        models: b.models.map((m) =>
          m.armorHash ? { ...m, armorHash: '0'.repeat(64) } : m,
        ),
      }),
    ).toThrow(/Source identity mismatch for atlas-original/);
  });

  // @spec docs/miniature-weapon-mounts.md
  it('checks the exact automatic assignments on unselected armor', () => {
    const body = gallery.bodies.find(
      (b) => b.defaultModel === 'preta-original',
    )!;
    const alternate = body.models.find((m) => m.id === 'preta-l4r4-original')!;
    const replace = (changes: Partial<IMiniatureAsset>) =>
      withBody({
        ...body,
        models: body.models.map((m) =>
          m === alternate ? { ...m, ...changes } : m,
        ),
      });
    expect(() =>
      replace({ automaticFor: [...alternate.automaticFor!] }),
    ).not.toThrow();
    for (const changes of [
      { automaticFor: undefined },
      { automaticFor: [body.referenceId] },
      { automaticFor: [...alternate.automaticFor!].reverse() },
      { unarmed: undefined },
    ])
      expect(() => replace(changes)).toThrow(
        /Source identity mismatch for preta-l4r4-original/,
      );
  });

  it('requires an exact match between each reviewed stock, source body and manifest mount', () => {
    expect(() => withMounts(mounts.models.slice(1))).toThrow(trial.stockId);
    expect(() =>
      withMounts([...mounts.models, { ...first, id: 'ambiguity' }]),
    ).toThrow(/duplicate-design/);
    expect(() =>
      withMounts([{ ...first, id: 'renamed' }, ...mounts.models.slice(1)]),
    ).toThrow(trial.stockId);
    expect(() =>
      withMounts([
        { ...first, mountTrial: { ...trial, baseId: 'unknown' } },
        ...mounts.models.slice(1),
      ]),
    ).toThrow(/unknown-base/);
    expect(() =>
      withMounts([
        { ...first, mountTrial: { ...trial, rosterHash: 'a'.repeat(64) } },
        ...mounts.models.slice(1),
      ]),
    ).toThrow(trial.stockId);
    expect(() =>
      withMounts([
        {
          ...first,
          mountTrial: {
            ...trial,
            surfaceHashes: { ...trial.surfaceHashes, studio: 'f'.repeat(64) },
          },
        },
        ...mounts.models.slice(1),
      ]),
    ).toThrow(trial.stockId);
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        bodyRecipes: inventory.bodyRecipes.filter((r) => r !== prepared),
      }),
    ).toThrow(/unreviewed/i);
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        bodyRecipes: [...inventory.bodyRecipes, prepared],
      }),
    ).toThrow(prepared.approvals[0].stockId);
    const wrongBase = { ...prepared, body: { ...prepared.body, id: 'other' } };
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        bodyRecipes: inventory.bodyRecipes.map((r) =>
          r === prepared ? wrongBase : r,
        ),
      }),
    ).toThrow(/other/);
  });
  it('checks every alternate against the source recipe even in a scoped run', () => {
    const b = gallery.bodies.find((b) => b.referenceId === 'anubis-abs-3l')!;
    const spare = b.models.find((m) => m.id !== b.defaultModel && m.designId)!;
    const replace = (model: IMiniatureAsset) =>
      withBody({
        ...b,
        models: b.models.map((m) => (m === spare ? model : m)),
      });
    expect(() => replace({ ...spare, designId: undefined })).toThrow(spare.id);
    expect(() =>
      replace({
        ...spare,
        designId: b.variantIds.find((id) => id !== spare.designId),
      }),
    ).toThrow(spare.id);
    expect(() =>
      withBody({ ...b, models: b.models.filter((m) => m !== spare) }),
    ).toThrow(spare.id);
    expect(() => withBody({ ...b, defaultModel: spare.id })).toThrow(
      b.referenceId,
    );
    expect(() =>
      withBody({ ...b, models: [...b.models, { ...spare, id: 'unlisted' }] }),
    ).toThrow(/unlisted/);
  });
  it('protects the reviewed Workshop body, source file and approved geometry even when the mount ID survives', () => {
    const wrongBody = {
      ...prepared,
      body: { ...prepared.body, referenceId: 'unexpected-reference' },
    };
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        bodyRecipes: inventory.bodyRecipes.map((r) =>
          r === prepared ? wrongBody : r,
        ),
      }),
    ).toThrow(prepared.approvals[0].stockId);
    expect(() =>
      withMounts([
        { ...first, original: 'other.stl' },
        ...mounts.models.slice(1),
      ]),
    ).toThrow(trial.stockId);
    expect(() =>
      withMounts([
        { ...first, board: { ...first.board, sha256: 'e'.repeat(64) } },
        ...mounts.models.slice(1),
      ]),
    ).toThrow(trial.stockId);
  });
  it('rejects missing gallery bodies, missing catalog rows and duplicate or missing conversion recipes', () => {
    const ref = gallery.bodies[0].referenceId;
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        gallery: { ...gallery, bodies: gallery.bodies.slice(1) },
      }),
    ).toThrow(ref);
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        entries: inventory.entries.filter((e) => e.id !== ref),
      }),
    ).toThrow(ref);
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        recipes: inventory.recipes.filter((r) => r.referenceId !== ref),
      }),
    ).toThrow(ref);
    expect(() =>
      checkedGalleryJobs({
        ...inventory,
        recipes: [...inventory.recipes, inventory.recipes[0]],
      }),
    ).toThrow(/duplicate|ambiguous/i);
  });
});

describe('gallery input integrity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mek-gallery-inputs-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it('rejects missing files, truncated files and same-size mutations before decoding', () => {
    const path = join(dir, id + '.board.glb');
    expect(() => readGalleryLevel(asset, 'board', dir)).toThrow(
      /Missing .*artist-a.board.glb/,
    );
    writeFileSync(path, bytes.subarray(0, bytes.length - 1));
    expect(() => readGalleryLevel(asset, 'board', dir)).toThrow(/digest/);
    const flipped = Buffer.from(bytes);
    flipped[flipped.length - 1] ^= 1;
    writeFileSync(path, flipped);
    expect(() => readGalleryLevel(asset, 'board', dir)).toThrow(/digest/);
  });
  it('also requires the embedded identity, detail and expected triangle count', () => {
    for (const level of ['board', 'studio'])
      writeFileSync(join(dir, id + '.' + level + '.glb'), bytes);
    expect(readGalleryLevel(asset, 'board', dir)[0].indices).toHaveLength(3);
    expect(() =>
      readGalleryLevel({ ...asset, sourceHash: 'f'.repeat(64) }, 'board', dir),
    ).toThrow(/identity/);
    expect(() => readGalleryLevel(asset, 'studio', dir)).toThrow(/identity/);
    expect(() =>
      readGalleryLevel(
        { ...asset, board: { ...geometry, triangles: 3 } },
        'board',
        dir,
      ),
    ).toThrow(/triangle/i);
    expect(() =>
      readGalleryLevel({ ...asset, id: '../artist-a' }, 'board', dir),
    ).toThrow(/name/);
  });
});
