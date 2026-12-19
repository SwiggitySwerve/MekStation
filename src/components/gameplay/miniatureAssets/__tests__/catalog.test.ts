/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { act, renderHook } from '@testing-library/react';
import React from 'react';

import installed from '../../../../../public/miniature-mounts/manifest.json';

type Catalog = typeof import('../catalog');
type Preferences = typeof import('../preferences');
type Logger = typeof import('@/utils/logger');

/** An installed entry picked by its id, never by its place in the list. */
function installedEntry(id: string): (typeof installed.models)[number] {
  const entry = installed.models.find((model) => model.id === id);
  if (!entry) throw new Error('Not installed: ' + id);
  return entry;
}
const panther = installedEntry('trial-panther-new-kit');
const wasp3s = installedEntry('trial-wasp-3s');
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const depictedTag = { family: 'sensor', name: 'ISTAG', location: 'Head' };
/** A generated entry of any shape that still names its id. */
type IEntry = Readonly<Record<string, unknown>> & { readonly id: string };

/** Loads the catalog, and the preferences that read it, against a manifest
 * the generator might plausibly emit. */
function loadWith(manifest: unknown): {
  catalog: Catalog;
  preferences: Preferences;
  warn: jest.SpyInstance;
} {
  let catalog!: Catalog;
  let preferences!: Preferences;
  let warn!: jest.SpyInstance;
  jest.isolateModules(() => {
    jest.doMock(
      '../../../../../public/miniature-mounts/manifest.json',
      () => manifest,
    );
    // The renderer is outside the isolated registry.
    jest.doMock('react', () => React);
    const { logger } = jest.requireActual<Logger>('@/utils/logger');
    warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    catalog = jest.requireActual<Catalog>('../catalog');
    preferences = jest.requireActual<Preferences>('../preferences');
  });
  jest.dontMock('../../../../../public/miniature-mounts/manifest.json');
  jest.dontMock('react');
  return { catalog, preferences, warn };
}

beforeEach(() => localStorage.clear());

describe('the installed mount pack', () => {
  it('rejects nothing, so CI fails while players keep the gallery', async () => {
    const { rejectedAssemblies, armMountTrial } = await import('../catalog');
    expect(rejectedAssemblies()).toEqual([]);
    for (const entry of installed.models)
      expect(armMountTrial(entry.mountTrial.stockId)?.id).toBe(entry.id);
  });
});

describe('an inconsistent generated entry', () => {
  const unknownBase = {
    ...clone(panther),
    id: 'trial-stale',
    mountTrial: {
      ...clone(panther.mountTrial),
      stockId: 'atlas-as7-d',
      baseId: 'no-such-print',
    },
  };

  it('is skipped with a warning instead of taking the page down', () => {
    let loaded: ReturnType<typeof loadWith> | undefined;
    expect(() => {
      loaded = loadWith({
        version: 1,
        models: [unknownBase, ...installed.models],
      });
    }).not.toThrow();
    const { rejectedAssemblies, armMountTrial, availableModels } =
      loaded!.catalog;
    const { warn } = loaded!;
    expect(rejectedAssemblies()).toEqual([
      { id: 'trial-stale', stockId: 'atlas-as7-d', reason: 'unknown-base' },
    ]);
    expect(armMountTrial('atlas-as7-d')).toBeUndefined();
    expect(availableModels('atlas-as7-d').map((m) => m.id)).not.toContain(
      'trial-stale',
    );
    expect(armMountTrial('panther-pnt-9r')?.id).toBe(panther.id);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('trial-stale'),
      expect.anything(),
    );
  });

  it.each<[string, IEntry, string]>([
    [
      'a print that does not match the base',
      { ...clone(panther), sourceHash: '0'.repeat(64) },
      'source-mismatch',
    ],
    [
      'a design outside the gallery',
      {
        ...clone(panther),
        mountTrial: { ...clone(panther.mountTrial), stockId: 'no-such-mech' },
      },
      'unknown-design',
    ],
    [
      'an id already used by a gallery print',
      { ...clone(panther), id: panther.mountTrial.baseId },
      'name-collision',
    ],
    [
      'an unservable file name',
      { ...clone(panther), id: 'Trial Panther' },
      'malformed',
    ],
    ['a missing digest', { ...clone(panther), board: undefined }, 'malformed'],
    [
      'a missing mount record',
      { ...clone(panther), mountTrial: 7 },
      'malformed',
    ],
    [
      'a print credited to another source with the same file hash',
      { ...clone(panther), source: 'atlas-r3' },
      'source-mismatch',
    ],
    [
      'a geometry digest without a triangle count',
      {
        ...clone(panther),
        board: { sha256: panther.board.sha256, bytes: panther.board.bytes },
      },
      'malformed',
    ],
    [
      'the reserved id of the fitted-equipment option',
      { ...clone(panther), id: 'fitted' },
      'name-collision',
    ],
    [
      'an id used by a gallery print of another body',
      { ...clone(panther), id: 'atlas-r3' },
      'name-collision',
    ],
    ...(
      [
        ['a single object', depictedTag],
        ['null', null],
        ['a text', 'ISTAG'],
        ['a list holding null', [null]],
        ['a list holding text', ['ISTAG']],
        ['a numeric name', [{ ...depictedTag, name: 5 }]],
        ['a missing family', [{ name: 'ISTAG', location: 'Head' }]],
        ['a numeric location', [{ ...depictedTag, location: 3 }]],
        ['an unknown location', [{ ...depictedTag, location: 'Tail' }]],
        ['a blank name', [{ ...depictedTag, name: ' ' }]],
      ] as const
    ).map(([shape, depicted]): [string, IEntry, string] => [
      `a depicted list given as ${shape}`,
      {
        ...clone(panther),
        mountTrial: { ...clone(panther.mountTrial), depicted },
      },
      'malformed',
    ]),
  ])('drops %s', (_, entry, reason) => {
    const { catalog } = loadWith({ version: 1, models: [entry] });
    expect(catalog.rejectedAssemblies()).toEqual([
      expect.objectContaining({ id: entry.id, reason }),
    ]);
    expect(catalog.armMountTrial('panther-pnt-9r')).toBeUndefined();
  });

  it.each([
    ['a valid depicted list', { depicted: [depictedTag] }, panther.id],
    ['an empty depicted list', { depicted: [] }, panther.id],
    ['an id that only contains a gallery id', {}, 'trial-atlas-r3'],
    ['an id that only starts with the reserved word', {}, 'fitted-pnt-9r'],
  ])('keeps an entry with %s', (_, trial, id) => {
    const entry = {
      ...clone(panther),
      id,
      mountTrial: { ...clone(panther.mountTrial), ...trial },
    };
    const { catalog } = loadWith({ version: 1, models: [entry] });
    expect(catalog.rejectedAssemblies()).toEqual([]);
    expect(catalog.armMountTrial('panther-pnt-9r')?.id).toBe(id);
  });

  it('drops every entry for a design that has two, in any order', () => {
    const twin = { ...clone(wasp3s), id: 'trial-wasp-3s-twin' };
    for (const models of [
      [wasp3s, twin, panther],
      [twin, panther, wasp3s],
    ]) {
      const { catalog } = loadWith({ version: 1, models });
      expect(catalog.armMountTrial('wasp-wsp-3s')).toBeUndefined();
      expect(
        catalog
          .rejectedAssemblies()
          .map(({ id, reason }) => id + ':' + reason)
          .sort(),
      ).toEqual([
        'trial-wasp-3s-twin:duplicate-design',
        'trial-wasp-3s:duplicate-design',
      ]);
      expect(catalog.armMountTrial('panther-pnt-9r')?.id).toBe(panther.id);
    }
  });

  it('drops every entry that shares one asset id across designs', () => {
    const other = {
      ...clone(panther),
      mountTrial: { ...clone(panther.mountTrial), stockId: 'panther-pnt-8z' },
    };
    const { catalog } = loadWith({ version: 1, models: [panther, other] });
    expect(catalog.armMountTrial('panther-pnt-9r')).toBeUndefined();
    expect(catalog.armMountTrial('panther-pnt-8z')).toBeUndefined();
    expect(catalog.rejectedAssemblies().map((r) => r.reason)).toEqual([
      'duplicate-id',
      'duplicate-id',
    ]);
  });

  it.each([
    ['an unknown version', { version: 99, models: installed.models }],
    ['no entry list', { version: 1 }],
    ['nothing at all', null],
  ])('offers no mount for %s', (_, manifest) => {
    const { catalog } = loadWith(manifest);
    expect(catalog.armMountTrial('panther-pnt-9r')).toBeUndefined();
    expect(catalog.rejectedAssemblies()).toEqual([
      { id: 'manifest', reason: 'unsupported-manifest' },
    ]);
  });

  it('returns a stored choice of a dropped mount to Automatic', () => {
    localStorage.setItem(
      'mekstation.miniatures.v1',
      JSON.stringify({ 'wasp-wsp-3s': wasp3s.id }),
    );
    const stale = { ...clone(wasp3s), sourceHash: '0'.repeat(64) };
    const { catalog, preferences } = loadWith({ version: 1, models: [stale] });
    const { result } = renderHook(() => preferences.useMiniatureChoices());
    expect(result.current.has('wasp-wsp-3s')).toBe(false);
    act(() => preferences.setMiniatureChoice('wasp-wsp-3s', wasp3s.id));
    expect(result.current.has('wasp-wsp-3s')).toBe(false);
    expect(catalog.stockModel('wasp-wsp-3s', wasp3s.id)?.id).toBe(
      catalog.stockModel('wasp-wsp-3s')?.id,
    );
    expect(catalog.stockModel('wasp-wsp-3s', wasp3s.id)?.mountTrial).toBe(
      undefined,
    );
  });
});

describe('manifest version 2 assembled mounts and pack helpers', () => {
  const pantherBody = {
    id: 'panther-bare',
    baseId: panther.mountTrial.baseId,
    board: { sha256: 'a'.repeat(64), bytes: 1000, surfaceHash: 'b'.repeat(64) },
    studio: {
      sha256: 'c'.repeat(64),
      bytes: 2000,
      surfaceHash: 'd'.repeat(64),
    },
    boardPieces: { sha256: 'e'.repeat(64), bytes: 300 },
    studioPieces: { sha256: 'f'.repeat(64), bytes: 600 },
  };
  const assembledPanther = {
    ...clone(panther),
    mountTrial: {
      ...clone(panther.mountTrial),
      parts: { body: 'panther-bare', pieces: ['right-arm|ppc@1'] },
    },
  };

  it('produces exact mountPartFile and mountPartPath names and rejects unsafe body ids', async () => {
    const { mountPartFile, mountPartPath } = await import('../pack');
    expect(mountPartFile('panther-bare', 'board')).toBe(
      'panther-bare.board.glb',
    );
    expect(mountPartFile('panther-bare', 'studio')).toBe(
      'panther-bare.studio.glb',
    );
    expect(mountPartFile('panther-bare', 'boardPieces')).toBe(
      'panther-bare.board.pieces.bin',
    );
    expect(mountPartFile('panther-bare', 'studioPieces')).toBe(
      'panther-bare.studio.pieces.bin',
    );
    expect(mountPartPath('panther-bare', 'boardPieces')).toBe(
      '/miniature-mounts/panther-bare.board.pieces.bin',
    );
    expect(() => mountPartFile('../escape', 'board')).toThrow();
    expect(() => mountPartFile('Bad_Id', 'studioPieces')).toThrow();
  });

  it('validates v2 manifests via mountPartsErrors and accepts valid assembled mounts in catalog', async () => {
    const { mountPartsErrors } = await import('../pack');
    const validManifest = {
      version: 2,
      mountBodies: [pantherBody],
      models: [assembledPanther, clone(wasp3s)],
    };
    expect(mountPartsErrors(validManifest)).toEqual([]);

    const { catalog } = loadWith(validManifest);
    expect(catalog.rejectedAssemblies()).toEqual([]);
    expect(catalog.armMountTrial('panther-pnt-9r')?.mountTrial?.parts).toEqual({
      body: 'panther-bare',
      pieces: ['right-arm|ppc@1'],
    });
    expect(catalog.armMountTrial('wasp-wsp-3s')?.id).toBe(wasp3s.id);
    expect(catalog.mountBody('panther-bare')).toEqual(pantherBody);
  });

  it('drops assembled mounts with missing body, mismatched baseId, bad body digests, or empty pieces', async () => {
    const { mountPartsErrors } = await import('../pack');
    const missingBody = {
      ...clone(wasp3s),
      id: 'trial-wasp-missing-body',
      mountTrial: {
        ...clone(wasp3s.mountTrial),
        parts: { body: 'no-such-body', pieces: ['left-arm|ml@1'] },
      },
    };
    const wrongBaseBody = {
      ...pantherBody,
      id: 'wrong-base-bare',
      baseId: 'atlas-r3',
    };
    const wrongBaseMount = {
      ...clone(wasp3s),
      id: 'trial-wasp-wrong-base',
      mountTrial: {
        ...clone(wasp3s.mountTrial),
        stockId: 'wasp-wsp-1a',
        parts: { body: 'wrong-base-bare', pieces: ['right-arm|ml@1'] },
      },
    };
    const emptyPieces = {
      ...clone(panther),
      id: 'trial-panther-empty',
      mountTrial: {
        ...clone(panther.mountTrial),
        stockId: 'panther-pnt-8z',
        parts: { body: 'panther-bare', pieces: [] },
      },
    };
    const badDigestBody = {
      ...pantherBody,
      id: 'bad-digest-bare',
      board: { sha256: 'a'.repeat(64), bytes: 1000 }, // missing surfaceHash
    };
    const badDigestMount = {
      ...clone(panther),
      id: 'trial-panther-bad-digest',
      mountTrial: {
        ...clone(panther.mountTrial),
        stockId: 'panther-pnt-10k',
        parts: { body: 'bad-digest-bare', pieces: ['right-arm|ppc@1'] },
      },
    };

    const manifest = {
      version: 2,
      mountBodies: [pantherBody, wrongBaseBody, badDigestBody],
      models: [
        assembledPanther,
        missingBody,
        wrongBaseMount,
        emptyPieces,
        badDigestMount,
      ],
    };
    const errors = mountPartsErrors(manifest as never);
    expect(errors.map((e) => e.id)).toEqual(
      expect.arrayContaining([
        'bad-digest-bare',
        'trial-wasp-missing-body',
        'trial-wasp-wrong-base',
        'trial-panther-empty',
        'trial-panther-bad-digest',
      ]),
    );

    const { catalog, warn } = loadWith(manifest);
    expect(catalog.armMountTrial('panther-pnt-9r')?.id).toBe(panther.id);
    expect(catalog.armMountTrial('wasp-wsp-3s')).toBeUndefined();
    expect(catalog.armMountTrial('wasp-wsp-1a')).toBeUndefined();
    expect(catalog.armMountTrial('panther-pnt-8z')).toBeUndefined();
    expect(catalog.armMountTrial('panther-pnt-10k')).toBeUndefined();
    expect(
      catalog
        .rejectedAssemblies()
        .map((r) => r.id)
        .sort(),
    ).toEqual([
      'trial-panther-bad-digest',
      'trial-panther-empty',
      'trial-wasp-missing-body',
      'trial-wasp-wrong-base',
    ]);
    expect(warn).toHaveBeenCalled();
  });

  it('rejects a version 1 mount that carries parts', () => {
    const { catalog } = loadWith({ version: 1, models: [assembledPanther] });
    expect(catalog.armMountTrial('panther-pnt-9r')).toBeUndefined();
    expect(catalog.rejectedAssemblies()).toEqual([
      expect.objectContaining({ id: panther.id, reason: 'malformed' }),
    ]);
  });
});
