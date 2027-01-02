// Pure rules of `npm run miniatures:fetch`: the pin and index contract, the
// bundles the manifests imply, request selection, bundle cutting and paths.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

import { describedFilesForManifests } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  assetPath,
  weaponUrl,
  type IMiniatureAsset,
  type IWeaponFiles,
  type MiniatureFile,
} from '@/components/gameplay/miniatureAssets/pack';

import { parseFetchArgs } from '../fetch/args';
import { openBundle, safeTarget } from '../fetch/bundle';
import {
  checkIndexDigest,
  parseIndex,
  parsePin,
  resolvePackLocation,
} from '../fetch/contract';
import { decodeBundle } from '../fetch/encoding';
import {
  expectedBundles,
  GALLERY_FOLDER,
  MOUNTS_FOLDER,
  parseManifests,
  WEAPONS_FOLDER,
} from '../fetch/manifests';
import { checkIndex, planFetch } from '../fetch/plan';
import { NO_WEAPONS, type IPackManifests } from '../fetch/types';
import {
  makeFixture,
  makeV2Fixture,
  sha,
  writePack,
  type IFixture,
} from './fetchFixture.test-support';

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8'));

const manifestsAt = (root: string): IPackManifests =>
  parseManifests(
    readJson(join(root, 'miniatures', 'manifest.json')),
    readJson(join(root, 'miniature-mounts', 'manifest.json')),
    readJson(join(root, 'miniature-weapons', 'manifest.json')),
  );

const PIN = {
  repository: 'SwiggitySwerve/MekStation-miniatures',
  tag: 'pack-2',
  baseUrl:
    'https://github.com/SwiggitySwerve/MekStation-miniatures/releases/download/pack-2',
  index: { sha256: '', bytes: 0 },
};

describe('pin and index contract', () => {
  it('reads the committed pin', () => {
    const pin = parsePin(readJson('config/miniature-packs.json'));
    expect(pin.tag).toBe('pack-11');
    expect(pin.baseUrl.endsWith('/releases/download/pack-11')).toBe(true);
    expect(pin.index).toEqual({
      sha256:
        '231356ef66f3e2a98364f39b3512046d73ddbc4ae2b932bfc4b5c0ed0ffcbeab',
      bytes: 1136428,
    });
  });

  it('rejects a pin with a missing, extra or mistyped field', () => {
    expect(() => parsePin({ ...PIN, extra: 1 })).toThrow(/extra/);
    expect(() => parsePin({ ...PIN, tag: 3 })).toThrow(/tag/);
    expect(() =>
      parsePin({ ...PIN, index: { sha256: 'xyz', bytes: 1 } }),
    ).toThrow(/sha256/);
    const { baseUrl: _drop, ...noBase } = PIN;
    expect(() => parsePin(noBase)).toThrow(/baseUrl/);
  });

  it('refuses the pinned remote until the pack is published, but allows --from', () => {
    expect(() => resolvePackLocation(PIN, null)).toThrow(/not published/);
    expect(resolvePackLocation(PIN, 'E:/mirror')).toEqual({
      kind: 'folder',
      location: resolve('E:/mirror'),
    });
    expect(resolvePackLocation(PIN, 'https://mirror.example/p')).toEqual({
      kind: 'url',
      location: 'https://mirror.example/p',
    });
    const published = { ...PIN, index: { sha256: 'a'.repeat(64), bytes: 9 } };
    expect(resolvePackLocation(published, null)).toEqual({
      kind: 'url',
      location: PIN.baseUrl,
    });
  });

  it('enforces the pinned index hash and size only when they are set', () => {
    const bytes = Buffer.from('{"version":1}');
    expect(() => checkIndexDigest(bytes, PIN)).not.toThrow();
    const right = {
      ...PIN,
      index: { sha256: sha(bytes), bytes: bytes.length },
    };
    expect(() => checkIndexDigest(bytes, right)).not.toThrow();
    const wrong = {
      ...PIN,
      index: { sha256: 'b'.repeat(64), bytes: bytes.length },
    };
    expect(() => checkIndexDigest(bytes, wrong)).toThrow(/index\.json/);
    const short = { ...right, index: { ...right.index, bytes: 3 } };
    expect(() => checkIndexDigest(bytes, short)).toThrow(/index\.json/);
  });

  it('accepts only the exact format 3 index shape', () => {
    const member = (path: string) => ({
      path,
      bytes: 1,
      sha256: 'c'.repeat(64),
    });
    const entry = (name: string, path: string) => ({
      name,
      bytes: 1,
      sha256: 'c'.repeat(64),
      rawBytes: 1,
      files: [member(path)],
    });
    const gallery = {
      referenceId: 'a',
      ...entry('gallery.a.bin.br', 'miniatures/a.board.glb'),
    };
    const mount = {
      baseId: 'a',
      ...entry('mounts.a.bin.br', 'miniature-mounts/m.board.glb'),
    };
    const thumbnails = entry('thumbnails.bin.br', 'miniatures/a.webp');
    const weapons = entry('weapons.bin.br', 'miniature-weapons/w.board.glb');
    const index = {
      version: 3,
      tag: 'pack-2',
      encoding: 'br',
      thumbnails,
      gallery: [gallery],
      mounts: [mount],
      weapons,
    };
    const parsed = parseIndex(index);
    expect(parsed.bundles.map((b) => [b.name, b.rawBytes])).toEqual([
      ['gallery.a.bin.br', 1],
      ['mounts.a.bin.br', 1],
      ['weapons.bin.br', 1],
      ['thumbnails.bin.br', 1],
    ]);
    expect(parsed.bundles[0].files[0].path).toBe('miniatures/a.board.glb');
    expect(() => parseIndex({ ...index, version: 2 })).toThrow(/version/);
    const { weapons: _weapons, ...noWeapons } = index;
    expect(() => parseIndex(noWeapons)).toThrow(/weapons/);
    expect(() => parseIndex({ ...index, encoding: 'zstd' })).toThrow(
      /encoding/,
    );
    expect(() => parseIndex({ ...index, note: 'x' })).toThrow(/note/);
    const { thumbnails: _drop, ...noThumbnails } = index;
    expect(() => parseIndex(noThumbnails)).toThrow(/thumbnails/);
    expect(() =>
      parseIndex({
        ...index,
        gallery: [{ ...gallery, files: [{ ...member('x'), bytes: -1 }] }],
      }),
    ).toThrow(/bytes/);
    expect(() =>
      parseIndex({ ...index, gallery: [{ ...gallery, rawBytes: 1.5 }] }),
    ).toThrow(/rawBytes/);
    expect(() =>
      parseIndex({ ...index, gallery: [{ ...gallery, compression: 'gzip' }] }),
    ).toThrow(/compression/);
    expect(() =>
      parseIndex({
        ...index,
        gallery: [{ ...gallery, name: 'gallery-a.bin' }],
      }),
    ).toThrow(/gallery-a\.bin/);
    expect(() =>
      parseIndex({ ...index, mounts: [{ ...mount, baseId: 'b' }] }),
    ).toThrow(/mounts\.a\.bin\.br/);
    expect(() =>
      parseIndex({
        ...index,
        thumbnails: { ...thumbnails, name: 'thumbs.bin.br' },
      }),
    ).toThrow(/thumbs\.bin\.br/);
    expect(() => parseIndex({ ...index, gallery: [gallery, gallery] })).toThrow(
      /twice/,
    );
  });

  it('decodes a bundle to exactly its recorded raw size, and no further', async () => {
    const raw = Buffer.from('raw member bytes '.repeat(40));
    const data = brotliCompressSync(raw);
    const decoded = await decodeBundle('b.bin.br', data, raw.length);
    expect(decoded.equals(raw)).toBe(true);
    await expect(
      decodeBundle('b.bin.br', data, raw.length + 1),
    ).rejects.toThrow(/b\.bin\.br.*decodes to/);
    await expect(
      decodeBundle('b.bin.br', data, raw.length - 1),
    ).rejects.toThrow(/b\.bin\.br/);
    await expect(
      decodeBundle('b.bin.br', Buffer.from('not brotli'), raw.length),
    ).rejects.toThrow(/b\.bin\.br/);
  });
});

type NamedBundles = readonly {
  name: string;
  files: readonly { path: string }[];
}[];
function expectSameBundles(actual: NamedBundles, wanted: NamedBundles) {
  const members = (bundles: NamedBundles) =>
    bundles.map((b) => ({ name: b.name, files: b.files.map((f) => f.path) }));
  expect(members(actual)).toEqual(members(wanted));
}

describe('bundles implied by the manifests', () => {
  let fixture: IFixture;
  let manifests: IPackManifests;
  beforeAll(() => {
    fixture = makeFixture();
    manifests = manifestsAt(fixture.manifestRoot);
  });

  it('lists the contract bundles and members in contract order', () => {
    expectSameBundles(expectedBundles(manifests), fixture.bundles);
  });

  it('picks a body, its mounts, the thumbnails, or a combination', () => {
    const names = (bodies: string[] | null, thumbnails: boolean) =>
      planFetch(manifests, { bodies, thumbnails }).bundles.map((b) => b.name);
    expect(names(null, false)).toHaveLength(6);
    expect(
      planFetch(manifests, { bodies: null, thumbnails: false }).everything,
    ).toBe(true);
    expect(names(['alpha-a1'], false)).toEqual([
      'gallery.alpha-a1.bin.br',
      'mounts.alpha-a1-pose.bin.br',
      'weapons.bin.br',
    ]);
    expect(names(['bravo-b2'], true)).toEqual([
      'gallery.bravo-b2.bin.br',
      'mounts.bravo-b2.bin.br',
      'thumbnails.bin.br',
    ]);
    expect(names(null, true)).toEqual(['thumbnails.bin.br']);
    expect(
      planFetch(manifests, { bodies: null, thumbnails: true }).everything,
    ).toBe(false);
    expect(() => names(['charlie-c3'], false)).toThrow(/charlie-c3/);
  });

  it('rejects a manifest id that could name a path outside its folder', () => {
    const gallery = readJson(
      join(fixture.manifestRoot, 'miniatures', 'manifest.json'),
    );
    const mounts = readJson(
      join(fixture.manifestRoot, 'miniature-mounts', 'manifest.json'),
    );
    const text = JSON.stringify(gallery).replace(
      '"id":"bravo-b2"',
      '"id":"../../bravo-b2"',
    );
    expect(() => parseManifests(JSON.parse(text), mounts, NO_WEAPONS)).toThrow(
      /bravo-b2/,
    );
  });

  it('rejects a weapons manifest with an unsafe or repeated shape, or none', () => {
    const read = (folder: string) =>
      readJson(join(fixture.manifestRoot, folder, 'manifest.json'));
    const weapons = read('miniature-weapons') as {
      shapes: { id: string }[];
    };
    const parse = (shapes: { id: string }[]) => () =>
      parseManifests(read('miniatures'), read('miniature-mounts'), {
        ...weapons,
        shapes,
      });
    const [first] = weapons.shapes;
    expect(parse(weapons.shapes)).not.toThrow();
    expect(parse([{ ...first, id: '../../evil' }])).toThrow(/evil/);
    expect(parse([first, first])).toThrow(/zap-long.*twice/);
    expect(() =>
      parseManifests(read('miniatures'), read('miniature-mounts'), {
        version: 2,
        shapes: [],
        bodies: [],
      }),
    ).toThrow(/version/);
  });

  it('rejects an index member that is not exactly a manifest file', () => {
    writePack(fixture, {
      index: (index) => {
        index.gallery[0].files[1].sha256 = 'd'.repeat(64);
        return index;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    expect(() => checkIndex(index, manifests, plan)).toThrow(
      /gallery\.alpha-a1\.bin\.br.*miniatures\/alpha-a1\.studio\.glb/,
    );
  });

  it('rejects an index member whose path tries to leave the pack folders', () => {
    writePack(fixture, {
      index: (index) => {
        index.gallery[1].files[0].path = 'miniatures/../../evil.board.glb';
        return index;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    expect(() => checkIndex(index, manifests, plan)).toThrow(
      /evil\.board\.glb/,
    );
    expect(() => safeTarget('/tmp/dest', 'miniatures/../../evil.glb')).toThrow(
      /outside/,
    );
    expect(() => safeTarget('/tmp/dest', 'public/x.glb')).toThrow(/outside/);
    expect(safeTarget('/tmp/dest', 'miniature-mounts/a.webp')).toBe(
      resolve('/tmp/dest', 'miniature-mounts', 'a.webp'),
    );
    expect(safeTarget('/tmp/dest', 'miniature-weapons/a.board.glb')).toBe(
      resolve('/tmp/dest', 'miniature-weapons', 'a.board.glb'),
    );
  });

  it('rejects a manifest file that no bundle supplies when everything is asked for', () => {
    writePack(fixture, {
      index: (index) => {
        index.mounts = index.mounts.filter((b) => b.baseId !== 'bravo-b2');
        return index;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const all = planFetch(manifests, { bodies: null, thumbnails: false });
    expect(() => checkIndex(index, manifests, all)).toThrow(
      /miniature-mounts\/trial-bravo-z\.board\.glb/,
    );
    const alpha = planFetch(manifests, {
      bodies: ['alpha-a1'],
      thumbnails: false,
    });
    expect(() => checkIndex(index, manifests, alpha)).not.toThrow();
  });

  it('rejects an index whose raw size disagrees with its members', () => {
    writePack(fixture, {
      index: (index) => {
        index.mounts[0].rawBytes += 1;
        return index;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    expect(() => checkIndex(index, manifests, plan)).toThrow(
      /mounts\.alpha-a1-pose\.bin\.br records \d+ raw bytes/,
    );
  });

  it('cuts a bundle into members and checks each against the manifest', async () => {
    writePack(fixture);
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    const entries = checkIndex(index, manifests, plan);
    const bundle = plan.bundles[0];
    const data = readFileSync(join(fixture.pack, bundle.name));
    const files = await openBundle(bundle, entries.get(bundle.name)!, data);
    expect(files.map((f) => f.path)).toEqual(
      fixture.bundles[0].files.map((f) => f.path),
    );
    files.forEach((f, i) =>
      expect(f.data.equals(fixture.bundles[0].files[i].data)).toBe(true),
    );

    const flipped = Buffer.from(data);
    flipped[5] ^= 1;
    await expect(
      openBundle(bundle, entries.get(bundle.name)!, flipped),
    ).rejects.toThrow(/gallery\.alpha-a1\.bin\.br/);
    await expect(
      openBundle(
        bundle,
        entries.get(bundle.name)!,
        data.subarray(0, data.length - 1),
      ),
    ).rejects.toThrow(/gallery\.alpha-a1\.bin\.br/);
  });

  it('checks every member even when the bundle hash agrees with tampered bytes', async () => {
    writePack(fixture, {
      rewrite: (name, data) => {
        if (name !== 'thumbnails.bin.br') return data;
        const out = Buffer.from(data);
        out[out.length - 1] ^= 1;
        return out;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: true });
    const entries = checkIndex(index, manifests, plan);
    const data = readFileSync(join(fixture.pack, 'thumbnails.bin.br'));
    await expect(
      openBundle(plan.bundles[0], entries.get('thumbnails.bin.br')!, data),
    ).rejects.toThrow(/miniature-mounts\/trial-bravo-z\.webp/);
  });
});

describe('command line', () => {
  it('reads the flags', () => {
    expect(parseFetchArgs([])).toEqual({
      bodies: null,
      thumbnails: false,
      from: null,
      dest: 'public',
      dryRun: false,
      force: false,
      prune: false,
      timeoutSeconds: 180,
    });
    expect(
      parseFetchArgs([
        '--bodies',
        'a-1, b-2',
        '--thumbnails',
        '--from',
        'E:/pack',
        '--dest',
        'out',
        '--dry-run',
        '--force',
        '--prune',
        '--timeout',
        '30',
      ]),
    ).toEqual({
      bodies: ['a-1', 'b-2'],
      thumbnails: true,
      from: 'E:/pack',
      dest: 'out',
      dryRun: true,
      force: true,
      prune: true,
      timeoutSeconds: 30,
    });
    expect(() => parseFetchArgs(['--body', 'x'])).toThrow();
    expect(() => parseFetchArgs(['--bodies', ' , '])).toThrow(/bodies/);
    for (const bad of ['0', '-5', 'abc', '1e9'])
      expect(() => parseFetchArgs(['--timeout', bad])).toThrow(/timeout/);
  });
});

describe('committed manifests', () => {
  it('plan one bundle per gallery profile, the mounts, the weapons and all thumbnails', () => {
    const manifests = manifestsAt('public');
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    const names = plan.bundles.map((b) => b.name);
    expect(names.filter((n) => n.startsWith('gallery.'))).toHaveLength(754);
    expect(names.filter((n) => n.startsWith('mounts.'))).toEqual([
      'mounts.panther-alley-cat-1.bin.br',
      'mounts.wasp-wsp-1l.bin.br',
      'mounts.catapult-cplt-c1.bin.br',
    ]);
    expect(names.slice(-2)).toEqual(['weapons.bin.br', 'thumbnails.bin.br']);
    expect(names).toHaveLength(759);

    const gallery = readJson('public/miniatures/manifest.json') as {
      bodies: {
        models: Record<string, { sha256?: string; bytes?: number }>[];
      }[];
    };
    const mounts = readJson('public/miniature-mounts/manifest.json') as {
      models: Record<string, { sha256?: string; bytes?: number }>[];
    };
    const described: string[] = [];
    const add = (folder: string, model: Record<string, unknown>) => {
      const id = String(model.id);
      described.push(
        `${folder}/${id}.board.glb`,
        `${folder}/${id}.studio.glb`,
        `${folder}/${id}.webp`,
      );
    };
    for (const body of gallery.bodies)
      for (const m of body.models) add('miniatures', m);
    for (const m of mounts.models) add('miniature-mounts', m);
    const { shapes } = readJson('public/miniature-weapons/manifest.json') as {
      shapes: { id: string }[];
    };
    for (const { id } of shapes)
      for (const level of ['board', 'studio'])
        described.push(`miniature-weapons/${id}.${level}.glb`);
    const members = plan.bundles.flatMap((b) => b.files.map((f) => f.path));
    expect(described).toHaveLength(4901);
    expect(new Set(members).size).toBe(members.length);
    expect([...members].sort()).toEqual([...described].sort());
  });
});

describe('one owner for file names', () => {
  const KINDS: readonly MiniatureFile[] = ['board', 'studio', 'thumbnail'];

  it('makes every member path the app path of its model and level', () => {
    const gallery = readJson('public/miniatures/manifest.json') as {
      bodies: { models: IMiniatureAsset[] }[];
    };
    const mounts = readJson('public/miniature-mounts/manifest.json') as {
      models: IMiniatureAsset[];
    };
    const assets = [
      ...gallery.bodies.flatMap((b) => b.models),
      ...mounts.models,
    ];
    const { shapes } = readJson('public/miniature-weapons/manifest.json') as {
      shapes: IWeaponFiles[];
    };
    const appPaths = [
      ...assets.flatMap((asset) =>
        KINDS.map((kind) => assetPath(asset, kind).slice(1)),
      ),
      ...shapes.flatMap((shape) =>
        (['board', 'studio'] as const).map((level) =>
          weaponUrl(shape, level).slice(1).replace(/\?.*/, ''),
        ),
      ),
    ].sort();
    const plan = planFetch(manifestsAt('public'), {
      bodies: null,
      thumbnails: false,
    });
    const members = plan.bundles
      .flatMap((b) => b.files.map((f) => f.path))
      .sort();
    expect(members).toEqual(appPaths);
  });

  it('gives each fetched model the asset the app reads, with its level paths', () => {
    const fixture = makeFixture();
    const manifests = manifestsAt(fixture.manifestRoot);
    const bundles = expectedBundles(manifests);
    const byPath = new Map(
      bundles.flatMap((b) => b.files.map((f) => [f.path, f])),
    );
    const assets = [
      ...manifests.bodies.flatMap((b) => b.models),
      ...manifests.mounts,
    ];
    for (const asset of assets)
      for (const kind of KINDS) {
        const member = byPath.get(assetPath(asset, kind).slice(1));
        expect(member).toEqual({
          path: assetPath(asset, kind).slice(1),
          sha256: asset[kind].sha256,
          bytes: asset[kind].bytes,
        });
      }
    for (const shape of manifests.weapons.shapes)
      for (const level of ['board', 'studio'] as const)
        expect(
          byPath.get(`miniature-weapons/${shape.id}.${level}.glb`),
        ).toEqual({
          path: `miniature-weapons/${shape.id}.${level}.glb`,
          sha256: shape[level].sha256,
          bytes: shape[level].bytes,
        });
    expect(byPath.size).toBe(assets.length * 3 + 4);
  });

  it('names the pack folders exactly as the app paths do', () => {
    const manifests = manifestsAt(makeFixture().manifestRoot);
    const folderOf = (asset: IMiniatureAsset) =>
      assetPath(asset, 'board').split('/')[1];
    expect(folderOf(manifests.bodies[0].models[0])).toBe(GALLERY_FOLDER);
    expect(folderOf(manifests.mounts[0])).toBe(MOUNTS_FOLDER);
    expect(weaponUrl(manifests.weapons.shapes[0], 'board').split('/')[1]).toBe(
      WEAPONS_FOLDER,
    );
  });

  it('writes only names the app could request', () => {
    for (const path of [
      'miniatures/alpha.extra.glb',
      'miniatures/Alpha.board.glb',
      'miniatures/alpha.board.png',
      'miniatures/manifest.json',
      'miniature-mounts/a--b.webp',
      'miniatures/alpha-bare.board.pieces.bin',
      'miniature-mounts/alpha-bare.extra.pieces.bin',
      'miniature-mounts/alpha-bare.board.pieces.txt',
      'miniature-mounts/nested/alpha-bare.board.pieces.bin',
      'miniature-weapons/alpha.webp',
      'miniature-weapons/alpha.board.pieces.bin',
    ])
      expect(() => safeTarget('/tmp/dest', path)).toThrow(
        /outside|not a model/,
      );
    expect(safeTarget('/tmp/dest', 'miniatures/alpha-a1.studio.glb')).toBe(
      resolve('/tmp/dest', 'miniatures', 'alpha-a1.studio.glb'),
    );
    expect(
      safeTarget(
        '/tmp/dest',
        'miniature-mounts/trial-alpha-bare.board.pieces.bin',
      ),
    ).toBe(
      resolve(
        '/tmp/dest',
        'miniature-mounts',
        'trial-alpha-bare.board.pieces.bin',
      ),
    );
    expect(
      safeTarget(
        '/tmp/dest',
        'miniature-mounts/trial-alpha-bare.studio.pieces.bin',
      ),
    ).toBe(
      resolve(
        '/tmp/dest',
        'miniature-mounts',
        'trial-alpha-bare.studio.pieces.bin',
      ),
    );
  });
});

describe('manifest version 2 assembled mounts', () => {
  it('plans shared body GLBs and piece libraries instead of baked mount mesh pairs', () => {
    const fixture = makeV2Fixture();
    const manifests = manifestsAt(fixture.manifestRoot);
    expect(manifests.mountBodies).toHaveLength(2);
    const bundles = expectedBundles(manifests);
    expectSameBundles(bundles, fixture.bundles);
    const alphaMountBundle = bundles.find(
      (b) => b.name === 'mounts.alpha-a1-pose.bin.br',
    )!;
    // Two mounts on alpha-a1-pose share one prepared body and its two libraries.
    expect(alphaMountBundle.files.map((f) => f.path)).toEqual([
      'miniature-mounts/trial-alpha-bare.board.glb',
      'miniature-mounts/trial-alpha-bare.studio.glb',
      'miniature-mounts/trial-alpha-bare.board.pieces.bin',
      'miniature-mounts/trial-alpha-bare.studio.pieces.bin',
    ]);
  });

  it('refuses a version 2 manifest whose assembled mount references a missing body', () => {
    const fixture = makeV2Fixture();
    const gallery = readJson(
      join(fixture.manifestRoot, 'miniatures', 'manifest.json'),
    );
    const mounts = readJson(
      join(fixture.manifestRoot, 'miniature-mounts', 'manifest.json'),
    ) as { mountBodies: unknown[] };
    mounts.mountBodies = [];
    expect(() => parseManifests(gallery, mounts, NO_WEAPONS)).toThrow(
      /trial-alpha-x.*unknown-body/,
    );
  });

  it('checks modelFiles.test-support firstMissingFile against v2 body, library and weapon files', () => {
    const fixture = makeV2Fixture();
    const gallery = readJson(
      join(fixture.manifestRoot, 'miniatures', 'manifest.json'),
    );
    const mounts = readJson(
      join(fixture.manifestRoot, 'miniature-mounts', 'manifest.json'),
    );
    const weapons = readJson(
      join(fixture.manifestRoot, 'miniature-weapons', 'manifest.json'),
    );
    const paths = describedFilesForManifests(gallery, mounts, weapons)
      .map((f) => f.path.slice(1))
      .sort();
    expect(paths).toEqual(fixture.files.map((f) => f.path).sort());
  });
});

describe('gallery bodies with their own connection points', () => {
  const points = (entry: Record<string, unknown>) => ({
    id: 'alpha-a1-bare',
    baseId: 'alpha-a1',
    board: entry.board,
    studio: entry.studio,
    points: true,
  });
  function withBody(change = (body: Record<string, unknown>) => body) {
    const { manifestRoot } = makeV2Fixture();
    const read = (dir: string) =>
      readJson(join(manifestRoot, dir, 'manifest.json'));
    const gallery = read('miniatures');
    const mounts = read('miniature-mounts') as {
      mountBodies: Record<string, unknown>[];
    };
    mounts.mountBodies.push(change(points(mounts.mountBodies[0])));
    return { gallery, mounts };
  }

  it('gives a body without any mount a bundle of its two meshes', () => {
    const { gallery, mounts } = withBody();
    const bundles = expectedBundles(
      parseManifests(gallery, mounts, NO_WEAPONS),
    );
    expect(
      bundles
        .find((b) => b.name === 'mounts.alpha-a1.bin.br')
        ?.files.map((f) => f.path),
    ).toEqual([
      'miniature-mounts/alpha-a1-bare.board.glb',
      'miniature-mounts/alpha-a1-bare.studio.glb',
    ]);
    expect(
      describedFilesForManifests(
        gallery as never,
        mounts as never,
        NO_WEAPONS as never,
      ).map((f) => f.path),
    ).toEqual(
      expect.arrayContaining(['/miniature-mounts/alpha-a1-bare.studio.glb']),
    );
  });

  it('refuses such a body with piece libraries as well', () => {
    const { gallery, mounts } = withBody((body) => ({
      ...body,
      boardPieces: { sha256: 'a'.repeat(64), bytes: 1 },
    }));
    expect(() => parseManifests(gallery, mounts, NO_WEAPONS)).toThrow(
      /takes no pieces/,
    );
  });
});
