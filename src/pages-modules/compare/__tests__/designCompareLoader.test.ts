/**
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import {
  loadDesignComparison,
  loadStockBasePreview,
} from '@/pages-modules/compare/designCompareLoader';

// The catalog stays unread here, so each side is compared as recorded;
// designCompareLoader.coldCatalog.test.ts covers the real catalog.
jest.mock('@/services/equipment/EquipmentRegistry', () => ({
  getEquipmentRegistry: () => ({
    initialize: () => Promise.resolve('ready'),
    isReady: () => false,
    getError: () => null,
  }),
}));

jest.mock('@/services/equipment/EquipmentLookupService', () => ({
  getEquipmentLookupService: () => ({
    initialize: () => Promise.resolve(),
    getById: () => undefined,
  }),
}));

type Reply = { status: number; body: unknown };

function fakeFetch(routes: Record<string, Reply>) {
  const calls: string[] = [];
  const fetchImpl = (url: string) => {
    calls.push(url);
    const reply = routes[url];
    if (!reply) return Promise.reject(new Error(`unexpected ${url}`));
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(reply.body),
    });
  };
  return { fetchImpl, calls };
}

const stock = {
  id: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  unitType: 'BattleMech',
  armor: { type: 'STANDARD', allocation: { HEAD: 9 } },
  equipment: [],
};

function saved(parsedData: Record<string, unknown>, currentVersion = 2) {
  return {
    id: 'custom-1',
    chassis: 'Atlas',
    variant: 'AS7-X',
    tonnage: 100,
    unitType: 'BattleMech',
    currentVersion,
    parsedData,
  };
}

const withLineage = {
  ...stock,
  id: 'custom-1',
  model: 'AS7-X',
  armor: { type: 'STANDARD', allocation: { HEAD: 8 } },
  sourceDefinition: { source: 'canonical', id: 'Atlas AS7-D' },
};

describe('loadDesignComparison', () => {
  it('compares the current saved design with its recorded stock original', async () => {
    const { fetchImpl, calls } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: saved(withLineage) },
      '/api/units?id=Atlas%20AS7-D&family=battlemechs': {
        status: 200,
        body: { success: true, data: stock },
      },
    });
    const result = await loadDesignComparison(
      { id: 'custom-1' },
      { kind: 'lineage' },
      fetchImpl,
    );
    expect(calls).toHaveLength(2);
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.design).toMatchObject({
      label: 'Atlas AS7-X',
      version: 2,
      isCurrent: true,
      href: '/units/custom-1',
    });
    expect(result.base).toMatchObject({
      label: 'Atlas AS7-D',
      source: 'lineage',
      href: '/compendium/units/Atlas%20AS7-D',
    });
    expect(result.lineage.status).toBe('known');
    expect(result.diff.armor[0]).toMatchObject({ location: 'HEAD', delta: -1 });
  });

  it('asks for a base instead of guessing when no original was recorded', async () => {
    const { fetchImpl, calls } = fakeFetch({
      '/api/units/custom/custom-1': {
        status: 200,
        body: saved({ ...stock, id: 'custom-1' }),
      },
    });
    const result = await loadDesignComparison(
      { id: 'custom-1' },
      { kind: 'lineage' },
      fetchImpl,
    );
    expect(calls).toEqual(['/api/units/custom/custom-1']);
    expect(result).toMatchObject({
      status: 'needs-base',
      reason: 'absent',
      design: { label: 'Atlas AS7-D' },
    });
  });

  it('reports an unreadable lineage record without guessing', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/custom-1': {
        status: 200,
        body: saved({ ...stock, sourceDefinition: { source: 'canonical' } }),
      },
    });
    await expect(
      loadDesignComparison({ id: 'custom-1' }, { kind: 'lineage' }, fetchImpl),
    ).resolves.toMatchObject({ status: 'needs-base', reason: 'unreadable' });
  });

  it('loads a named saved version and another saved design at a version', async () => {
    const { fetchImpl, calls } = fakeFetch({
      '/api/units/custom/custom-1/versions/1': {
        status: 200,
        body: { unitId: 'custom-1', version: 1, parsedData: withLineage },
      },
      '/api/units/custom/custom-1': {
        status: 200,
        body: saved(withLineage, 3),
      },
      '/api/units/custom/custom-2/versions/4': {
        status: 200,
        body: { unitId: 'custom-2', version: 4, parsedData: stock },
      },
      '/api/units/custom/custom-2': {
        status: 200,
        body: { ...saved(stock, 5), id: 'custom-2' },
      },
    });
    const result = await loadDesignComparison(
      { id: 'custom-1', version: 1 },
      { kind: 'custom', id: 'custom-2', version: 4 },
      fetchImpl,
    );
    expect(calls).toContain('/api/units/custom/custom-1/versions/1');
    expect(result).toMatchObject({
      status: 'ready',
      design: { version: 1, isCurrent: false, currentVersion: 3 },
      base: { version: 4, source: 'chosen', href: '/units/custom-2' },
    });
  });

  it.each([
    { id: 'custom-other', currentVersion: 2 },
    { id: 'custom-1', currentVersion: 0 },
  ])(
    'rejects a current response with the wrong identity %o',
    async (identity) => {
      const { fetchImpl, calls } = fakeFetch({
        '/api/units/custom/custom-1': {
          status: 200,
          body: { ...saved(withLineage), ...identity },
        },
      });
      await expect(
        loadDesignComparison(
          { id: 'custom-1' },
          { kind: 'lineage' },
          fetchImpl,
        ),
      ).resolves.toMatchObject({
        status: 'error',
        side: 'design',
        kind: 'failed',
      });
      expect(calls).toEqual(['/api/units/custom/custom-1']);
    },
  );

  it.each([
    { unitId: 'custom-other', version: 1 },
    { unitId: 'custom-1', version: 2 },
  ])('rejects a substituted saved base revision %o', async (revision) => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: saved(withLineage) },
      '/api/units/custom/custom-1/versions/1': {
        status: 200,
        body: { ...revision, parsedData: withLineage },
      },
    });
    await expect(
      loadDesignComparison(
        { id: 'custom-1' },
        { kind: 'custom', id: 'custom-1', version: 1 },
        fetchImpl,
      ),
    ).resolves.toMatchObject({ status: 'error', side: 'base', kind: 'failed' });
  });

  it('reports a missing saved version distinctly from a missing design', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/custom-1': {
        status: 200,
        body: saved(withLineage, 2),
      },
      '/api/units/custom/custom-1/versions/9': {
        status: 404,
        body: { error: 'Version 9 not found for unit "custom-1"' },
      },
    });
    await expect(
      loadDesignComparison(
        { id: 'custom-1', version: 9 },
        { kind: 'lineage' },
        fetchImpl,
      ),
    ).resolves.toEqual({
      status: 'error',
      side: 'design',
      kind: 'version-missing',
      message:
        'Saved design "Atlas AS7-X" has no version 9. The latest is version 2.',
    });
  });

  it('reports a missing saved design', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/gone': {
        status: 404,
        body: { error: 'Unit "gone" not found' },
      },
    });
    await expect(
      loadDesignComparison({ id: 'gone' }, { kind: 'lineage' }, fetchImpl),
    ).resolves.toMatchObject({
      status: 'error',
      side: 'design',
      kind: 'not-found',
    });
  });

  it('reports a recorded original that is no longer in the catalog', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: saved(withLineage) },
      '/api/units?id=Atlas%20AS7-D&family=battlemechs': {
        status: 404,
        body: { success: false, error: 'Unit not found: Atlas AS7-D' },
      },
    });
    await expect(
      loadDesignComparison({ id: 'custom-1' }, { kind: 'lineage' }, fetchImpl),
    ).resolves.toMatchObject({
      status: 'error',
      side: 'base',
      kind: 'not-found',
      message:
        'The recorded original "Atlas AS7-D" is not in the stock catalog.',
    });
  });

  it('passes a non-mech stock family through to the catalog API', async () => {
    const { fetchImpl, calls } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: saved(stock) },
      '/api/units?id=Ontos&family=vehicles': {
        status: 200,
        body: {
          success: true,
          data: { ...stock, id: 'Ontos', unitType: 'Vehicle' },
        },
      },
    });
    const result = await loadDesignComparison(
      { id: 'custom-1' },
      { kind: 'stock', id: 'Ontos', family: 'vehicles' },
      fetchImpl,
    );
    expect(calls[1]).toBe('/api/units?id=Ontos&family=vehicles');
    expect(result).toMatchObject({
      status: 'ready',
      base: { href: '/compendium/units/Ontos?family=vehicles' },
    });
  });

  it('reads an original recorded without a family in the saved family, not a same-id BattleMech', async () => {
    const vehicle = {
      ...stock,
      id: 'custom-1',
      family: 'vehicles',
      unitType: 'Vehicle',
      sourceDefinition: { source: 'canonical', id: 'Ontos' },
    };
    const { fetchImpl, calls } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: saved(vehicle) },
      '/api/units?id=Ontos': {
        status: 200,
        body: { success: true, data: { ...stock, id: 'Ontos' } },
      },
      '/api/units?id=Ontos&family=vehicles': {
        status: 200,
        body: {
          success: true,
          data: { ...stock, id: 'Ontos', unitType: 'Vehicle', model: 'OHO-1' },
        },
      },
    });
    const result = await loadDesignComparison(
      { id: 'custom-1' },
      { kind: 'lineage' },
      fetchImpl,
    );
    expect(calls[1]).toBe('/api/units?id=Ontos&family=vehicles');
    expect(result).toMatchObject({
      status: 'ready',
      lineage: {
        status: 'known',
        base: { kind: 'stock', id: 'Ontos', family: 'vehicles' },
      },
      base: {
        source: 'lineage',
        href: '/compendium/units/Ontos?family=vehicles',
      },
    });
  });

  it('turns a network failure into an error state', async () => {
    const fetchImpl = () => Promise.reject(new Error('offline'));
    await expect(
      loadDesignComparison({ id: 'custom-1' }, { kind: 'lineage' }, fetchImpl),
    ).resolves.toMatchObject({
      status: 'error',
      side: 'design',
      kind: 'failed',
    });
  });

  it('rejects a saved payload without design data', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units/custom/custom-1': { status: 200, body: { id: 'custom-1' } },
    });
    await expect(
      loadDesignComparison({ id: 'custom-1' }, { kind: 'lineage' }, fetchImpl),
    ).resolves.toMatchObject({
      status: 'error',
      side: 'design',
      kind: 'unsupported',
    });
  });
});

describe('loadStockBasePreview', () => {
  it.each([
    { id: 'Other', unitType: 'Vehicle' },
    { id: 'Ontos', unitType: 'BattleMech' },
  ])(
    'refuses a stock response for a different family or id %o',
    async (data) => {
      const { fetchImpl } = fakeFetch({
        '/api/units?id=Ontos&family=vehicles': {
          status: 200,
          body: { success: true, data },
        },
      });
      await expect(
        loadStockBasePreview(
          { kind: 'stock', id: 'Ontos', family: 'vehicles' },
          fetchImpl,
        ),
      ).resolves.toMatchObject({ status: 'error', kind: 'failed' });
    },
  );

  it('loads the family-qualified stock base without a saved design', async () => {
    const { fetchImpl, calls } = fakeFetch({
      '/api/units?id=Ontos&family=vehicles': {
        status: 200,
        body: {
          success: true,
          data: {
            id: 'Ontos',
            unitType: 'Vehicle',
            chassis: 'Ontos',
            model: 'OHO-1',
          },
        },
      },
    });
    await expect(
      loadStockBasePreview(
        { kind: 'stock', id: 'Ontos', family: 'vehicles' },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      status: 'ready',
      base: {
        label: 'Ontos OHO-1',
        href: '/compendium/units/Ontos?family=vehicles',
        ref: { kind: 'stock', id: 'Ontos', family: 'vehicles' },
      },
    });
    expect(calls).toEqual(['/api/units?id=Ontos&family=vehicles']);
  });

  it('reports a stock base missing from the catalog', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/units?id=Gone': { status: 404, body: { success: false } },
    });
    await expect(
      loadStockBasePreview({ kind: 'stock', id: 'Gone' }, fetchImpl),
    ).resolves.toEqual({
      status: 'error',
      kind: 'not-found',
      message: 'Stock unit "Gone" is not in the catalog.',
    });
  });
});
