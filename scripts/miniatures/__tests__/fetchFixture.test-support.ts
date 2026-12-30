// A small made-up pack for the fetch tests: two gallery bodies, three mounts on
// two bases, two weapon shapes, and the thumbnails of the bodies and mounts,
// each bundle Brotli-compressed. The bundles
// and index are built here from the contract directly, not from the code under
// test, so a planning bug cannot agree with itself.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

export interface IFixtureFile {
  readonly path: string;
  readonly data: Buffer;
}

export interface IFixtureBundle {
  readonly name: string;
  /** The index key: a gallery body, a mount base, or the name of a bundle of
   * which there is one. */
  readonly key: {
    readonly referenceId?: string;
    readonly baseId?: string;
    readonly only?: 'thumbnails' | 'weapons';
  };
  readonly files: IFixtureFile[];
}

export interface IFixture {
  readonly root: string;
  readonly manifestRoot: string;
  readonly pack: string;
  readonly dest: string;
  readonly files: IFixtureFile[];
  readonly bundles: IFixtureBundle[];
}

export const sha = (data: Buffer): string =>
  createHash('sha256').update(data).digest('hex');

const content = (path: string, size: number): Buffer => {
  const seed = Buffer.from(path + '|');
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i++) out[i] = seed[i % seed.length] ^ (i & 0xff);
  return out;
};

const digest = (data: Buffer) => ({ sha256: sha(data), bytes: data.length });

const GALLERY = [
  { referenceId: 'alpha-a1', models: ['alpha-a1', 'alpha-a1-pose'] },
  { referenceId: 'bravo-b2', models: ['bravo-b2'] },
];
const MOUNTS = [
  { id: 'trial-alpha-x', baseId: 'alpha-a1-pose', bodyId: 'trial-alpha-bare' },
  { id: 'trial-alpha-y', baseId: 'alpha-a1-pose', bodyId: 'trial-alpha-bare' },
  { id: 'trial-bravo-z', baseId: 'bravo-b2', bodyId: 'trial-bravo-bare' },
];
const MOUNT_BODIES = [
  { id: 'trial-alpha-bare', baseId: 'alpha-a1-pose' },
  { id: 'trial-bravo-bare', baseId: 'bravo-b2' },
];

/** Shapes for the body `alpha-a1`; the other bodies have no points. */
const WEAPONS = ['zap-long', 'boom-short'];
const weaponPaths = WEAPONS.flatMap((id) => [
  `miniature-weapons/${id}.board.glb`,
  `miniature-weapons/${id}.studio.glb`,
]);

/** The files of both pack shapes start with the gallery's and the weapons';
 * `add` carries the size sequence on to the mount files. */
function galleryFiles() {
  const files = new Map<string, Buffer>();
  let size = 40;
  const add = (path: string) => files.set(path, content(path, (size += 7)));
  for (const body of GALLERY)
    for (const id of body.models)
      for (const kind of ['board.glb', 'studio.glb', 'webp'])
        add(`miniatures/${id}.${kind}`);
  weaponPaths.forEach(add);
  return { files, add };
}

/** Every file of the made-up pack, keyed by its path under `public/`. */
function makeFiles(): Map<string, Buffer> {
  const { files, add } = galleryFiles();
  for (const mount of MOUNTS)
    for (const kind of ['board.glb', 'studio.glb', 'webp'])
      add(`miniature-mounts/${mount.id}.${kind}`);
  return files;
}

/** The gallery manifest, with the entry builders its mounts share. */
function manifestEntries(files: Map<string, Buffer>) {
  const file = (path: string) => digest(files.get(path)!);
  const model = (folder: string, id: string) => ({
    source: id,
    original: `${id}.stl`,
    sourceHash: sha(Buffer.from(id)),
    board: { ...file(`${folder}/${id}.board.glb`), triangles: 10 },
    studio: { ...file(`${folder}/${id}.studio.glb`), triangles: 20 },
    thumbnail: file(`${folder}/${id}.webp`),
  });
  const gallery = {
    version: 1,
    sources: {},
    bodies: GALLERY.map((body) => ({
      referenceId: body.referenceId,
      chassis: body.referenceId,
      tonnage: 20,
      variantIds: [body.referenceId],
      defaultModel: body.models[0],
      models: body.models.map((id) => ({
        id,
        name: id,
        ...model('miniatures', id),
      })),
    })),
  };
  return { file, model, gallery };
}

const mountTrial = (mount: (typeof MOUNTS)[number]) => ({
  stockId: mount.id,
  baseId: mount.baseId,
  rosterHash: sha(Buffer.from('roster ' + mount.id)),
  surfaceHashes: {
    board: sha(Buffer.from('board ' + mount.id)),
    studio: sha(Buffer.from('studio ' + mount.id)),
  },
});

function writeJson(
  root: string,
  files: Map<string, Buffer>,
  gallery: object,
  mounts: object,
): void {
  const mesh = (id: string, level: string) => ({
    ...digest(files.get(`miniature-weapons/${id}.${level}.glb`)!),
    triangles: 10,
  });
  const weapons = {
    version: 1,
    shapes: WEAPONS.map((id) => ({
      id,
      board: mesh(id, 'board'),
      studio: mesh(id, 'studio'),
    })),
    bodies: [{ id: 'alpha-a1', seats: [] }],
  };
  for (const [folder, manifest] of [
    ['miniatures', gallery],
    ['miniature-mounts', mounts],
    ['miniature-weapons', weapons],
  ] as const) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(
      join(root, folder, 'manifest.json'),
      JSON.stringify(manifest),
    );
  }
}

function writeManifests(root: string, files: Map<string, Buffer>): void {
  const { model, gallery } = manifestEntries(files);
  const mounts = {
    version: 1,
    models: MOUNTS.map((mount) => ({
      id: mount.id,
      name: mount.id,
      mountTrial: mountTrial(mount),
      ...model('miniature-mounts', mount.id),
    })),
  };
  writeJson(root, files, gallery, mounts);
}

/** The bundles named by the contract, in contract order. `mountMembers` holds
 * each mount base with the paths its bundle carries. */
function contractBundles(
  files: Map<string, Buffer>,
  mountMembers: readonly (readonly [string, readonly string[]])[],
): IFixtureBundle[] {
  const pick = (paths: readonly string[]) =>
    paths.map((path) => ({ path, data: files.get(path)! }));
  const bundles: IFixtureBundle[] = GALLERY.map((body) => ({
    name: `gallery.${body.referenceId}.bin.br`,
    key: { referenceId: body.referenceId },
    files: pick(
      body.models.flatMap((id) => [
        `miniatures/${id}.board.glb`,
        `miniatures/${id}.studio.glb`,
      ]),
    ),
  }));
  for (const [baseId, paths] of mountMembers)
    bundles.push({
      name: `mounts.${baseId}.bin.br`,
      key: { baseId },
      files: pick(paths),
    });
  bundles.push({
    name: 'weapons.bin.br',
    key: { only: 'weapons' },
    files: pick(weaponPaths),
  });
  bundles.push({
    name: 'thumbnails.bin.br',
    key: { only: 'thumbnails' },
    files: pick([
      ...GALLERY.flatMap((b) => b.models.map((id) => `miniatures/${id}.webp`)),
      ...MOUNTS.map((m) => `miniature-mounts/${m.id}.webp`),
    ]),
  });
  return bundles;
}

export interface IPackEdits {
  /** Change a bundle's published (Brotli) bytes after its index entry is computed. */
  readonly tamper?: (name: string, data: Buffer) => Buffer;
  /** Change a bundle's raw bytes before it is compressed and indexed. */
  readonly rewrite?: (name: string, data: Buffer) => Buffer;
  /** Change a bundle's published bytes before its index entry is computed. */
  readonly encoded?: (name: string, data: Buffer) => Buffer;
  /** Change the index object before it is written. */
  readonly index?: (index: IIndexShape) => IIndexShape;
}

export interface IIndexMemberShape {
  path: string;
  bytes: number;
  sha256: string;
}

/** One bundle entry: `bytes` and `sha256` describe the `.br` asset. */
export interface IIndexEntryShape {
  name: string;
  bytes: number;
  sha256: string;
  rawBytes: number;
  files: IIndexMemberShape[];
}

/** The format 3 `index.json` shape. */
export interface IIndexShape {
  version: number;
  tag: string;
  encoding: string;
  thumbnails: IIndexEntryShape;
  gallery: ({ referenceId: string } & IIndexEntryShape)[];
  mounts: ({ baseId: string } & IIndexEntryShape)[];
  weapons: IIndexEntryShape;
}

/** Write `index.json` and every bundle; returns the index file's digest. */
export function writePack(
  fixture: IFixture,
  edits: IPackEdits = {},
): { sha256: string; bytes: number } {
  mkdirSync(fixture.pack, { recursive: true });
  const gallery: IIndexShape['gallery'] = [];
  const mounts: IIndexShape['mounts'] = [];
  const only: Partial<Record<'thumbnails' | 'weapons', IIndexEntryShape>> = {};
  for (const bundle of fixture.bundles) {
    let raw = Buffer.concat(bundle.files.map((f) => f.data));
    if (edits.rewrite) raw = edits.rewrite(bundle.name, raw);
    let data = brotliCompressSync(raw);
    if (edits.encoded) data = edits.encoded(bundle.name, data);
    const entry: IIndexEntryShape = {
      name: bundle.name,
      ...digest(data),
      rawBytes: raw.length,
      files: bundle.files.map((f) => ({ path: f.path, ...digest(f.data) })),
    };
    if (bundle.key.referenceId !== undefined)
      gallery.push({ referenceId: bundle.key.referenceId, ...entry });
    else if (bundle.key.baseId !== undefined)
      mounts.push({ baseId: bundle.key.baseId, ...entry });
    else only[bundle.key.only!] = entry;
    if (edits.tamper) data = edits.tamper(bundle.name, data);
    writeFileSync(join(fixture.pack, bundle.name), data);
  }
  let index: IIndexShape = {
    version: 3,
    tag: 'pack-2',
    encoding: 'br',
    thumbnails: only.thumbnails!,
    gallery,
    mounts,
    weapons: only.weapons!,
  };
  if (edits.index) index = edits.index(index);
  const bytes = Buffer.from(JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(fixture.pack, 'index.json'), bytes);
  return digest(bytes);
}

export function makeFixture(): IFixture {
  const root = mkdtempSync(join(tmpdir(), 'minis-fetch-'));
  const files = makeFiles();
  const manifestRoot = join(root, 'public');
  writeManifests(manifestRoot, files);
  const mountMembers = ['alpha-a1-pose', 'bravo-b2'].map(
    (baseId) =>
      [
        baseId,
        MOUNTS.filter((m) => m.baseId === baseId).flatMap((m) => [
          `miniature-mounts/${m.id}.board.glb`,
          `miniature-mounts/${m.id}.studio.glb`,
        ]),
      ] as const,
  );
  return {
    root,
    manifestRoot,
    pack: join(root, 'pack'),
    dest: join(root, 'dest'),
    files: [...files].map(([path, data]) => ({ path, data })),
    bundles: contractBundles(files, mountMembers),
  };
}

/** A version 2 fixture whose mounts assemble from shared prepared bodies and
 * piece libraries instead of baked mount GLB pairs. */
export function makeV2Fixture(): IFixture {
  const root = mkdtempSync(join(tmpdir(), 'minis-fetch-v2-'));
  const { files, add } = galleryFiles();
  for (const body of MOUNT_BODIES)
    for (const kind of [
      'board.glb',
      'studio.glb',
      'board.pieces.bin',
      'studio.pieces.bin',
    ])
      add(`miniature-mounts/${body.id}.${kind}`);
  for (const mount of MOUNTS) add(`miniature-mounts/${mount.id}.webp`);

  const { file, gallery } = manifestEntries(files);
  const mounts = {
    version: 2,
    mountBodies: MOUNT_BODIES.map((body) => ({
      id: body.id,
      baseId: body.baseId,
      board: {
        ...file(`miniature-mounts/${body.id}.board.glb`),
        surfaceHash: sha(Buffer.from('bare-board ' + body.id)),
      },
      studio: {
        ...file(`miniature-mounts/${body.id}.studio.glb`),
        surfaceHash: sha(Buffer.from('bare-studio ' + body.id)),
      },
      boardPieces: file(`miniature-mounts/${body.id}.board.pieces.bin`),
      studioPieces: file(`miniature-mounts/${body.id}.studio.pieces.bin`),
    })),
    models: MOUNTS.map((mount) => ({
      id: mount.id,
      name: mount.id,
      source: mount.id,
      original: `${mount.id}.stl`,
      sourceHash: sha(Buffer.from(mount.id)),
      mountTrial: {
        ...mountTrial(mount),
        parts: {
          body: mount.bodyId,
          pieces: [`right-arm|laser.s2@1`],
        },
      },
      // Virtual digests of the assembled mount GLBs (not separate files).
      board: {
        sha256: sha(Buffer.from('virtual-board ' + mount.id)),
        bytes: 120,
        triangles: 10,
      },
      studio: {
        sha256: sha(Buffer.from('virtual-studio ' + mount.id)),
        bytes: 240,
        triangles: 20,
      },
      thumbnail: file(`miniature-mounts/${mount.id}.webp`),
    })),
  };
  const manifestRoot = join(root, 'public');
  writeJson(manifestRoot, files, gallery, mounts);
  const mountMembers = MOUNT_BODIES.map(
    (body) =>
      [
        body.baseId,
        [
          `miniature-mounts/${body.id}.board.glb`,
          `miniature-mounts/${body.id}.studio.glb`,
          `miniature-mounts/${body.id}.board.pieces.bin`,
          `miniature-mounts/${body.id}.studio.pieces.bin`,
        ],
      ] as const,
  );

  return {
    root,
    manifestRoot,
    pack: join(root, 'pack'),
    dest: join(root, 'dest'),
    files: [...files].map(([path, data]) => ({ path, data })),
    bundles: contractBundles(files, mountMembers),
  };
}
