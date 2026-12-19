/** @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md */
// Pure rules of `npm run miniatures:fetch`: the pin and index contract, the
// bundles the manifests imply, request selection, bundle cutting and paths.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  assetPath,
  type IMiniatureAsset,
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
import {
  expectedBundles,
  GALLERY_FOLDER,
  MOUNTS_FOLDER,
  parseManifests,
} from '../fetch/manifests';
import { checkIndex, planFetch } from '../fetch/plan';
import { type IPackManifests } from '../fetch/types';
import {
  makeFixture,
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
  );

const PIN = {
  repository: 'SwiggitySwerve/MekStation-miniatures',
  tag: 'pack-1',
  baseUrl:
    'https://github.com/SwiggitySwerve/MekStation-miniatures/releases/download/pack-1',
  index: { sha256: '', bytes: 0 },
};

describe('pin and index contract', () => {
  it('reads the committed pin', () => {
    const pin = parsePin(readJson('config/miniature-packs.json'));
    expect(pin.tag).toBe('pack-1');
    expect(pin.baseUrl.endsWith('/releases/download/pack-1')).toBe(true);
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

  it('accepts only the exact index shape', () => {
    const member = {
      path: 'miniatures/a.board.glb',
      bytes: 1,
      sha256: 'c'.repeat(64),
    };
    const bundle = {
      name: 'gallery-a.bin',
      bytes: 1,
      sha256: 'c'.repeat(64),
      files: [member],
    };
    const index = { version: 1, tag: 'pack-1', bundles: [bundle] };
    expect(parseIndex(index).bundles[0].files[0].path).toBe(member.path);
    expect(() => parseIndex({ ...index, version: 2 })).toThrow(/version/);
    expect(() => parseIndex({ ...index, note: 'x' })).toThrow(/note/);
    expect(() =>
      parseIndex({
        ...index,
        bundles: [{ ...bundle, files: [{ ...member, bytes: -1 }] }],
      }),
    ).toThrow(/bytes/);
    expect(() =>
      parseIndex({ ...index, bundles: [{ ...bundle, compression: 'gzip' }] }),
    ).toThrow(/compression/);
    expect(() => parseIndex({ ...index, bundles: [bundle, bundle] })).toThrow(
      /twice/,
    );
  });
});

describe('bundles implied by the manifests', () => {
  let fixture: IFixture;
  let manifests: IPackManifests;
  beforeAll(() => {
    fixture = makeFixture();
    manifests = manifestsAt(fixture.manifestRoot);
  });

  it('lists the contract bundles and members in contract order', () => {
    const got = expectedBundles(manifests).map((b) => ({
      name: b.name,
      files: b.files.map((f) => f.path),
    }));
    const want = fixture.bundles.map((b) => ({
      name: b.name,
      files: b.files.map((f) => f.path),
    }));
    expect(got).toEqual(want);
  });

  it('picks a body, its mounts, the thumbnails, or a combination', () => {
    const names = (bodies: string[] | null, thumbnails: boolean) =>
      planFetch(manifests, { bodies, thumbnails }).bundles.map((b) => b.name);
    expect(names(null, false)).toHaveLength(5);
    expect(
      planFetch(manifests, { bodies: null, thumbnails: false }).everything,
    ).toBe(true);
    expect(names(['alpha-a1'], false)).toEqual([
      'gallery-alpha-a1.bin',
      'mounts-alpha-a1-pose.bin',
    ]);
    expect(names(['bravo-b2'], true)).toEqual([
      'gallery-bravo-b2.bin',
      'mounts-bravo-b2.bin',
      'thumbnails.bin',
    ]);
    expect(names(null, true)).toEqual(['thumbnails.bin']);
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
    expect(() => parseManifests(JSON.parse(text), mounts)).toThrow(/bravo-b2/);
  });

  it('rejects an index member that is not exactly a manifest file', () => {
    writePack(fixture, {
      index: (index) => {
        index.bundles[0].files[1].sha256 = 'd'.repeat(64);
        return index;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    expect(() => checkIndex(index, manifests, plan)).toThrow(
      /gallery-alpha-a1\.bin.*miniatures\/alpha-a1\.studio\.glb/,
    );
  });

  it('rejects an index member whose path tries to leave the pack folders', () => {
    writePack(fixture, {
      index: (index) => {
        index.bundles[1].files[0].path = 'miniatures/../../evil.board.glb';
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
  });

  it('rejects a manifest file that no bundle supplies when everything is asked for', () => {
    writePack(fixture, {
      index: (index) => {
        index.bundles = index.bundles.filter(
          (b) => b.name !== 'mounts-bravo-b2.bin',
        );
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

  it('cuts a bundle into members and checks each against the manifest', () => {
    writePack(fixture);
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    const entries = checkIndex(index, manifests, plan);
    const bundle = plan.bundles[0];
    const data = readFileSync(join(fixture.pack, bundle.name));
    const files = openBundle(bundle, entries.get(bundle.name)!, data);
    expect(files.map((f) => f.path)).toEqual(
      fixture.bundles[0].files.map((f) => f.path),
    );
    files.forEach((f, i) =>
      expect(f.data.equals(fixture.bundles[0].files[i].data)).toBe(true),
    );

    const flipped = Buffer.from(data);
    flipped[5] ^= 1;
    expect(() =>
      openBundle(bundle, entries.get(bundle.name)!, flipped),
    ).toThrow(/gallery-alpha-a1\.bin/);
    expect(() =>
      openBundle(
        bundle,
        entries.get(bundle.name)!,
        data.subarray(0, data.length - 1),
      ),
    ).toThrow(/gallery-alpha-a1\.bin/);
  });

  it('checks every member even when the bundle hash agrees with tampered bytes', () => {
    writePack(fixture, {
      rewrite: (name, data) => {
        if (name !== 'thumbnails.bin') return data;
        const out = Buffer.from(data);
        out[out.length - 1] ^= 1;
        return out;
      },
    });
    const index = parseIndex(readJson(join(fixture.pack, 'index.json')));
    const plan = planFetch(manifests, { bodies: null, thumbnails: true });
    const entries = checkIndex(index, manifests, plan);
    const data = readFileSync(join(fixture.pack, 'thumbnails.bin'));
    expect(() =>
      openBundle(plan.bundles[0], entries.get('thumbnails.bin')!, data),
    ).toThrow(/miniature-mounts\/trial-bravo-z\.webp/);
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
  it('plan 173 gallery bundles, 3 mount bundles and the thumbnails for all 1,956 files', () => {
    const manifests = manifestsAt('public');
    const plan = planFetch(manifests, { bodies: null, thumbnails: false });
    const names = plan.bundles.map((b) => b.name);
    expect(names.filter((n) => n.startsWith('gallery-'))).toHaveLength(173);
    expect(names.filter((n) => n.startsWith('mounts-'))).toEqual([
      'mounts-panther-alley-cat-1.bin',
      'mounts-wasp-wsp-1l.bin',
      'mounts-catapult-cplt-c1.bin',
    ]);
    expect(names[names.length - 1]).toBe('thumbnails.bin');
    expect(names).toHaveLength(177);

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
    const members = plan.bundles.flatMap((b) => b.files.map((f) => f.path));
    expect(described).toHaveLength(1956);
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
    const appPaths = assets
      .flatMap((asset) => KINDS.map((kind) => assetPath(asset, kind).slice(1)))
      .sort();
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
    expect(byPath.size).toBe(assets.length * 3);
  });

  it('names the pack folders exactly as the app paths do', () => {
    const manifests = manifestsAt(makeFixture().manifestRoot);
    const folderOf = (asset: IMiniatureAsset) =>
      assetPath(asset, 'board').split('/')[1];
    expect(folderOf(manifests.bodies[0].models[0])).toBe(GALLERY_FOLDER);
    expect(folderOf(manifests.mounts[0])).toBe(MOUNTS_FOLDER);
  });

  it('writes only names the app could request', () => {
    for (const path of [
      'miniatures/alpha.extra.glb',
      'miniatures/Alpha.board.glb',
      'miniatures/alpha.board.png',
      'miniatures/manifest.json',
      'miniature-mounts/a--b.webp',
    ])
      expect(() => safeTarget('/tmp/dest', path)).toThrow(
        /outside|not a model/,
      );
    expect(safeTarget('/tmp/dest', 'miniatures/alpha-a1.studio.glb')).toBe(
      resolve('/tmp/dest', 'miniatures', 'alpha-a1.studio.glb'),
    );
  });
});
