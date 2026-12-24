import {
  buildDesignCompareHref,
  buildStockCompareHref,
  parseCompareRoute,
  resolveDesignLineage,
} from '@/pages-modules/compare/designCompareRoute';

describe('parseCompareRoute', () => {
  it('keeps the stock catalog comparison when no design is named', () => {
    expect(parseCompareRoute({})).toEqual({ mode: 'catalog' });
  });

  it('opens the design picker with nothing selected', () => {
    expect(parseCompareRoute({ mode: 'design' })).toEqual({
      mode: 'design',
      design: null,
      base: { kind: 'lineage' },
    });
  });

  it('defaults the base to the recorded lineage', () => {
    expect(parseCompareRoute({ design: 'custom-1' })).toEqual({
      mode: 'design',
      design: { id: 'custom-1' },
      base: { kind: 'lineage' },
    });
  });

  it('reads a saved design version and a stock base with its family', () => {
    expect(
      parseCompareRoute({
        design: 'custom-1',
        designVersion: '3',
        base: 'stock:Ontos-OHO-1',
        baseFamily: 'vehicles',
      }),
    ).toEqual({
      mode: 'design',
      design: { id: 'custom-1', version: 3 },
      base: { kind: 'stock', id: 'Ontos-OHO-1', family: 'vehicles' },
    });
  });

  it.each(['gunemplacements', 'buildings', 'handheld'])(
    'refuses %s as the base in plain words',
    (baseFamily) => {
      expect(
        parseCompareRoute({
          design: 'custom-1',
          base: 'stock:x',
          baseFamily,
        }),
      ).toMatchObject({
        mode: 'invalid',
        message:
          'Gun emplacements, buildings and handheld weapons are for look-up only. Choose another unit.',
      });
    },
  );

  it('keeps colons inside a stock id after the prefix', () => {
    expect(
      parseCompareRoute({ design: 'c', base: 'stock:odd:id' }),
    ).toMatchObject({ base: { kind: 'stock', id: 'odd:id' } });
  });

  it('reads another saved design as the base with an optional version', () => {
    expect(
      parseCompareRoute({
        design: 'custom-1',
        base: 'custom:custom-2',
        baseVersion: '2',
      }),
    ).toEqual({
      mode: 'design',
      design: { id: 'custom-1' },
      base: { kind: 'custom', id: 'custom-2', version: 2 },
    });
  });

  it.each([
    [{ design: 'c', designVersion: '0' }, 'designVersion'],
    [{ design: 'c', designVersion: '1.5' }, 'designVersion'],
    [{ design: 'c', designVersion: 'latest' }, 'designVersion'],
    [{ design: 'c', base: 'custom:d', baseVersion: '-2' }, 'baseVersion'],
    [{ design: 'c', base: 'stock:x', baseVersion: '2' }, 'baseVersion'],
    [{ design: 'c', base: 'mystery:x' }, 'base'],
    [{ design: 'c', base: 'stock:' }, 'base'],
    [{ design: 'c', base: 'stock:x', baseFamily: 'mechs' }, 'baseFamily'],
    [{ design: ['a', 'b'] }, 'design'],
    [{ designVersion: '2' }, 'design'],
    [{ base: 'stock:x' }, 'design'],
    [{ mode: 'design', base: 'custom:x' }, 'design'],
    [{ mode: 'design', designVersion: '2' }, 'design'],
    [{ mode: 'design', baseFamily: 'vehicles' }, 'baseFamily'],
    [{ mode: 'design', base: 'stock:x', baseVersion: '2' }, 'baseVersion'],
    [{ mode: 'design', base: 'stock:x', baseFamily: 'mechs' }, 'baseFamily'],
    [{ mode: 'design', base: 'stock:' }, 'base'],
  ])('rejects malformed query %j on %s', (query, field) => {
    const route = parseCompareRoute(query);
    expect(route.mode).toBe('invalid');
    expect(route.mode === 'invalid' && route.field).toBe(field);
  });
});

describe('buildStockCompareHref', () => {
  it('opens saved-design mode with a family-qualified stock base', () => {
    expect(buildStockCompareHref('Ontos OHO-1', 'vehicles')).toBe(
      '/compare?mode=design&base=stock%3AOntos%20OHO-1&baseFamily=vehicles',
    );
    expect(
      parseCompareRoute({
        mode: 'design',
        base: 'stock:Ontos OHO-1',
        baseFamily: 'vehicles',
      }),
    ).toEqual({
      mode: 'design',
      design: null,
      base: { kind: 'stock', id: 'Ontos OHO-1', family: 'vehicles' },
    });
  });

  it.each([
    'battlemechs',
    'vehicles',
    'aerospace',
    'capital',
    'battlearmor',
    'infantry',
    'protomechs',
  ] as const)(
    'round-trips a %s stock base to the same API lookup',
    (family) => {
      const href = buildStockCompareHref('a:b c', family);
      const query = Object.fromEntries(
        new URL(href, 'http://x').searchParams.entries(),
      );
      const route = parseCompareRoute(query);
      expect(route).toMatchObject({
        mode: 'design',
        design: null,
        base: { kind: 'stock', id: 'a:b c' },
      });
      // BattleMechs is the API default, so the URL leaves it implicit.
      expect(route.mode === 'design' && route.base).toEqual(
        family === 'battlemechs'
          ? { kind: 'stock', id: 'a:b c' }
          : { kind: 'stock', id: 'a:b c', family },
      );
    },
  );

  it('keeps the stock base when a saved design is then picked', () => {
    const route = parseCompareRoute(
      Object.fromEntries(
        new URL(
          buildStockCompareHref('Elemental', 'battlearmor'),
          'http://x',
        ).searchParams.entries(),
      ),
    );
    if (route.mode !== 'design') throw new Error(route.mode);
    expect(buildDesignCompareHref({ id: 'custom-1' }, route.base)).toBe(
      '/compare?design=custom-1&base=stock%3AElemental&baseFamily=battlearmor',
    );
  });
});

describe('buildDesignCompareHref', () => {
  it('links a saved design against its recorded original', () => {
    expect(buildDesignCompareHref({ id: 'custom 1' })).toBe(
      '/compare?design=custom%201',
    );
  });

  it('round-trips every base kind through the parser', () => {
    const cases = [
      { design: { id: 'a', version: 4 }, base: { kind: 'lineage' as const } },
      {
        design: { id: 'a' },
        base: { kind: 'stock' as const, id: 'Atlas AS7-D' },
      },
      {
        design: { id: 'a' },
        base: {
          kind: 'stock' as const,
          id: 'Ontos',
          family: 'vehicles' as const,
        },
      },
      {
        design: { id: 'a' },
        base: { kind: 'custom' as const, id: 'b', version: 2 },
      },
    ];
    for (const { design, base } of cases) {
      const href = buildDesignCompareHref(design, base);
      const query = Object.fromEntries(
        new URL(href, 'http://x').searchParams.entries(),
      );
      expect(parseCompareRoute(query)).toEqual({
        mode: 'design',
        design,
        base,
      });
    }
  });

  it('omits the battlemech family because it is the API default', () => {
    expect(
      buildDesignCompareHref(
        { id: 'a' },
        { kind: 'stock', id: 'x', family: 'battlemechs' },
      ),
    ).toBe('/compare?design=a&base=stock%3Ax');
  });
});

describe('resolveDesignLineage', () => {
  it('names the canonical original the editor recorded', () => {
    expect(
      resolveDesignLineage('custom-1', {
        sourceDefinition: {
          source: 'canonical',
          id: 'Atlas AS7-D',
          family: 'battlemechs',
        },
      }),
    ).toEqual({
      status: 'known',
      base: { kind: 'stock', id: 'Atlas AS7-D', family: 'battlemechs' },
    });
  });

  it('reads a canonical original without a family from the saved family', () => {
    const sourceDefinition = {
      source: 'canonical',
      id: 'manticore-heavy-tank',
    };
    expect(
      resolveDesignLineage('custom-1', {
        family: 'vehicles',
        unitType: 'Vehicle',
        sourceDefinition,
      }),
    ).toEqual({
      status: 'known',
      base: { kind: 'stock', id: 'manticore-heavy-tank', family: 'vehicles' },
    });
    expect(
      resolveDesignLineage('custom-1', {
        unitType: 'Aerospace',
        sourceDefinition,
      }),
    ).toEqual({
      status: 'known',
      base: { kind: 'stock', id: 'manticore-heavy-tank', family: 'aerospace' },
    });
  });

  it('keeps the family the original recorded over the saved family', () => {
    expect(
      resolveDesignLineage('custom-1', {
        family: 'vehicles',
        unitType: 'Vehicle',
        sourceDefinition: {
          source: 'canonical',
          id: 'x',
          family: 'battlemechs',
        },
      }),
    ).toEqual({
      status: 'known',
      base: { kind: 'stock', id: 'x', family: 'battlemechs' },
    });
  });

  it('leaves the family to the catalog default when nothing records one', () => {
    expect(
      resolveDesignLineage('custom-1', {
        sourceDefinition: { source: 'canonical', id: 'x' },
      }),
    ).toEqual({ status: 'known', base: { kind: 'stock', id: 'x' } });
  });

  it.each([
    [{ family: 'tanks' }],
    [{ family: 'vehicles', unitType: 'BattleMech' }],
  ])(
    'reports a canonical original without a family unreadable when the saved family %j does not validate',
    (savedFamily) => {
      expect(
        resolveDesignLineage('custom-1', {
          ...savedFamily,
          sourceDefinition: { source: 'canonical', id: 'x' },
        }).status,
      ).toBe('unreadable');
    },
  );

  it('names another saved design at its recorded version', () => {
    expect(
      resolveDesignLineage('custom-1', {
        sourceDefinition: { source: 'custom', id: 'custom-0', version: 3 },
      }),
    ).toEqual({
      status: 'known',
      base: { kind: 'custom', id: 'custom-0', version: 3 },
    });
  });

  it('never guesses an original when no lineage was recorded', () => {
    expect(resolveDesignLineage('custom-1', { chassis: 'Atlas' })).toEqual({
      status: 'absent',
    });
  });

  it('treats a self reference as no original', () => {
    expect(
      resolveDesignLineage('custom-1', {
        sourceDefinition: { source: 'custom', id: 'custom-1', version: 2 },
      }),
    ).toEqual({ status: 'absent' });
  });

  it.each([
    [{ source: 'canonical' }],
    [{ source: 'remote', id: 'x' }],
    [{ source: 'canonical', id: 'x', family: 'mechs' }],
    [{ source: 'custom', id: 'x', version: 0 }],
    ['Atlas AS7-D'],
  ])(
    'reports unreadable lineage %j instead of guessing',
    (sourceDefinition) => {
      expect(
        resolveDesignLineage('custom-1', { sourceDefinition }).status,
      ).toBe('unreadable');
    },
  );
});
