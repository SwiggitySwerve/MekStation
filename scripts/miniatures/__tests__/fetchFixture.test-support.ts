/** @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md */
// A small made-up pack-2 for the fetch tests: two gallery bodies, three mounts
// on two bases and their thumbnails, each bundle Brotli-compressed. The bundles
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
  /** The index key: a gallery body, a mount base, or neither for thumbnails. */
  readonly key: { readonly referenceId?: string; readonly baseId?: string };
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

/** Every file of the made-up pack, keyed by its path under `public/`. */
function makeFiles(): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let size = 40;
  const add = (path: string) => files.set(path, content(path, (size += 7)));
  for (const body of GALLERY)
    for (const id of body.models)
      for (const kind of ['board.glb', 'studio.glb', 'webp'])
        add(`miniatures/${id}.${kind}`);
  for (const mount of MOUNTS)
    for (const kind of ['board.glb', 'studio.glb', 'webp'])
      add(`miniature-mounts/${mount.id}.${kind}`);
  return files;
}

function writeManifests(root: string, files: Map<string, Buffer>): void {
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
  const mounts = {
    version: 1,
    models: MOUNTS.map((mount) => ({
      id: mount.id,
      name: mount.id,
      mountTrial: {
        stockId: mount.id,
        baseId: mount.baseId,
        rosterHash: sha(Buffer.from('roster ' + mount.id)),
        surfaceHashes: {
          board: sha(Buffer.from('board ' + mount.id)),
          studio: sha(Buffer.from('studio ' + mount.id)),
        },
      },
      ...model('miniature-mounts', mount.id),
    })),
  };
  mkdirSync(join(root, 'miniatures'), { recursive: true });
  mkdirSync(join(root, 'miniature-mounts'), { recursive: true });
  writeFileSync(
    join(root, 'miniatures', 'manifest.json'),
    JSON.stringify(gallery),
  );
  writeFileSync(
    join(root, 'miniature-mounts', 'manifest.json'),
    JSON.stringify(mounts),
  );
}

/** The bundles named by the contract, in contract order. */
function contractBundles(files: Map<string, Buffer>): IFixtureBundle[] {
  const pick = (paths: string[]) =>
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
  for (const baseId of ['alpha-a1-pose', 'bravo-b2'])
    bundles.push({
      name: `mounts.${baseId}.bin.br`,
      key: { baseId },
      files: pick(
        MOUNTS.filter((m) => m.baseId === baseId).flatMap((m) => [
          `miniature-mounts/${m.id}.board.glb`,
          `miniature-mounts/${m.id}.studio.glb`,
        ]),
      ),
    });
  bundles.push({
    name: 'thumbnails.bin.br',
    key: {},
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

/** The pack-2 `index.json` shape. */
export interface IIndexShape {
  version: number;
  tag: string;
  encoding: string;
  thumbnails: IIndexEntryShape;
  gallery: ({ referenceId: string } & IIndexEntryShape)[];
  mounts: ({ baseId: string } & IIndexEntryShape)[];
}

/** Write `index.json` and every bundle; returns the index file's digest. */
export function writePack(
  fixture: IFixture,
  edits: IPackEdits = {},
): { sha256: string; bytes: number } {
  mkdirSync(fixture.pack, { recursive: true });
  const gallery: IIndexShape['gallery'] = [];
  const mounts: IIndexShape['mounts'] = [];
  let thumbnails: IIndexEntryShape | null = null;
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
    else thumbnails = entry;
    if (edits.tamper) data = edits.tamper(bundle.name, data);
    writeFileSync(join(fixture.pack, bundle.name), data);
  }
  let index: IIndexShape = {
    version: 2,
    tag: 'pack-2',
    encoding: 'br',
    thumbnails: thumbnails!,
    gallery,
    mounts,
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
  return {
    root,
    manifestRoot,
    pack: join(root, 'pack'),
    dest: join(root, 'dest'),
    files: [...files].map(([path, data]) => ({ path, data })),
    bundles: contractBundles(files),
  };
}

/** A version 2 fixture whose mounts assemble from shared prepared bodies and
 * piece libraries instead of baked mount GLB pairs. */
export function makeV2Fixture(): IFixture {
  const root = mkdtempSync(join(tmpdir(), 'minis-fetch-v2-'));
  const files = new Map<string, Buffer>();
  let size = 40;
  const add = (path: string) => files.set(path, content(path, (size += 7)));
  for (const body of GALLERY)
    for (const id of body.models)
      for (const kind of ['board.glb', 'studio.glb', 'webp'])
        add(`miniatures/${id}.${kind}`);
  for (const body of MOUNT_BODIES)
    for (const kind of [
      'board.glb',
      'studio.glb',
      'board.pieces.bin',
      'studio.pieces.bin',
    ])
      add(`miniature-mounts/${body.id}.${kind}`);
  for (const mount of MOUNTS) add(`miniature-mounts/${mount.id}.webp`);

  const file = (path: string) => digest(files.get(path)!);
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
        source: id,
        original: `${id}.stl`,
        sourceHash: sha(Buffer.from(id)),
        board: { ...file(`miniatures/${id}.board.glb`), triangles: 10 },
        studio: { ...file(`miniatures/${id}.studio.glb`), triangles: 20 },
        thumbnail: file(`miniatures/${id}.webp`),
      })),
    })),
  };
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
        stockId: mount.id,
        baseId: mount.baseId,
        rosterHash: sha(Buffer.from('roster ' + mount.id)),
        surfaceHashes: {
          board: sha(Buffer.from('board ' + mount.id)),
          studio: sha(Buffer.from('studio ' + mount.id)),
        },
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
  mkdirSync(join(manifestRoot, 'miniatures'), { recursive: true });
  mkdirSync(join(manifestRoot, 'miniature-mounts'), { recursive: true });
  writeFileSync(
    join(manifestRoot, 'miniatures', 'manifest.json'),
    JSON.stringify(gallery),
  );
  writeFileSync(
    join(manifestRoot, 'miniature-mounts', 'manifest.json'),
    JSON.stringify(mounts),
  );

  const pick = (paths: string[]) =>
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
  for (const body of MOUNT_BODIES)
    bundles.push({
      name: `mounts.${body.baseId}.bin.br`,
      key: { baseId: body.baseId },
      files: pick([
        `miniature-mounts/${body.id}.board.glb`,
        `miniature-mounts/${body.id}.studio.glb`,
        `miniature-mounts/${body.id}.board.pieces.bin`,
        `miniature-mounts/${body.id}.studio.pieces.bin`,
      ]),
    });
  bundles.push({
    name: 'thumbnails.bin.br',
    key: {},
    files: pick([
      ...GALLERY.flatMap((b) => b.models.map((id) => `miniatures/${id}.webp`)),
      ...MOUNTS.map((m) => `miniature-mounts/${m.id}.webp`),
    ]),
  });

  return {
    root,
    manifestRoot,
    pack: join(root, 'pack'),
    dest: join(root, 'dest'),
    files: [...files].map(([path, data]) => ({ path, data })),
    bundles,
  };
}
