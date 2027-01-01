/** @spec docs/miniature-weapon-mounts.md */
import { modelBody } from '@/components/gameplay/miniatureAssets/catalog';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';

import { checkRecipes, readRecipes } from '../recipes';
import { galleryOrigins, gallerySource } from '../verify';

const recipes = readRecipes();
const profile = recipes.filter(
  (row) => row.referenceId === 'preta-c-prt-o-invictus',
);
const shared = profile.find((row) => row.default === 'preta-original')!;
const alternate = profile.find((row) =>
  row.models.some((m) => m.id === 'preta-l4r4-original'),
)!;
const entry = alternate.models.find((m) => m.id === 'preta-l4r4-original')!;
const roster = workshopEntries();
const design = 'preta-c-prt-oa-dominus';

it('rejects stale armor assignments during offline pack verification', () => {
  const origins = galleryOrigins(recipes);
  const ref = alternate.referenceId;
  const body = modelBody(ref)!;
  const asset = body.models.find((m) => m.id === entry.id)!;
  expect(gallerySource(origins, body, asset).entry).toBe(entry);
  expect(() =>
    gallerySource(origins, { ...body, referenceId: 'another-profile' }, asset),
  ).toThrow(/source/i);
  for (const change of [
    { automaticFor: undefined },
    { automaticFor: [ref] },
    { unarmed: undefined },
    { armorHash: 'changed' },
  ]) {
    expect(() => gallerySource(origins, body, { ...asset, ...change })).toThrow(
      /preta-l4r4-original/,
    );
  }
});

it('rejects an installed default that silently selects an alternate for the whole profile', () => {
  const body = modelBody(shared.referenceId)!;
  const asset = body.models.find((m) => m.id === shared.default)!;
  expect(() =>
    gallerySource(
      galleryOrigins(recipes),
      { ...body, defaultModel: entry.id },
      asset,
    ),
  ).toThrow(/wrong recipe default/i);
});

it('accepts an alternate before its shared armor default', () => {
  expect(entry.automaticFor).toContain(design);
  expect(() => checkRecipes([alternate, shared], roster)).not.toThrow();
});

it('rejects empty, repeated and out-of-profile automatic assignments', () => {
  for (const automaticFor of [[], [design, design], ['atlas-as7-d']]) {
    const row = { ...alternate, models: [{ ...entry, automaticFor }] };
    expect(() => checkRecipes([shared, row], roster)).toThrow(/automatic/i);
  }
});

it('rejects alternate stock armor with no automatic assignments', () => {
  const unused = {
    ...alternate,
    models: [{ ...entry, automaticFor: undefined }],
  };
  expect(() => checkRecipes([unused, shared], roster)).toThrow(
    /automatic.*preta-l4r4-original/i,
  );
});

it('leaves a stock design on the shared armor after all alternate rows', () => {
  const ids = roster.find((r) => r.id === shared.referenceId)!.variantIds!;
  const assign = (id: string, automaticFor: readonly string[]) => ({
    ...alternate,
    models: [{ ...entry, id, automaticFor: [...automaticFor] }],
  });
  const first = assign('first-body', ids.slice(0, -1));
  const last = assign('last-body', ids.slice(-1));
  expect(() => checkRecipes([first, shared], roster)).not.toThrow();
  expect(() => checkRecipes([first, shared, last], roster)).toThrow(
    /default.*preta-c-prt-o-invictus/i,
  );
  expect(() =>
    checkRecipes([shared, assign('all-designs', ids)], roster),
  ).toThrow(/default.*preta-c-prt-o-invictus/i);
});

it('rejects two alternate bodies claiming the same stock design', () => {
  const sibling = {
    ...alternate,
    models: [{ ...entry, id: 'another-body', automaticFor: [design] }],
  };
  expect(() => checkRecipes([shared, alternate, sibling], roster)).toThrow(
    /duplicate automatic/i,
  );
});

it('allows only alternate stock armor to claim an automatic assignment', () => {
  const ordinary = {
    ...alternate,
    models: [{ ...entry, stockArmor: undefined }],
  };
  expect(() => checkRecipes([shared, ordinary], roster)).toThrow(/automatic/i);
  const claimed = {
    ...shared,
    models: shared.models.map((m) => ({ ...m, automaticFor: [design] })),
  };
  expect(() => checkRecipes([claimed], roster)).toThrow(/automatic/i);
});

it('requires a shared armor default in the same profile', () => {
  const ordinary = {
    ...shared,
    models: shared.models.map((m) => ({ ...m, stockArmor: undefined })),
  };
  expect(() => checkRecipes([alternate], roster)).toThrow(/missing default/i);
  const other = recipes.find((row) => row.default === 'atlas-original')!;
  expect(() => checkRecipes([alternate, ordinary, other], roster)).toThrow(
    /armor default/i,
  );
});
