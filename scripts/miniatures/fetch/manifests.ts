/**
 * The committed manifests are the authority for every fetched file. This
 * reads each model as the app's asset record and derives each bundle's
 * members with the app's own path rule (`assetPath` in miniatureAssets/pack),
 * never from names supplied by the pack.
 */
import type { MiniatureLevel } from '@/components/gameplay/miniatureAssets/format';

import {
  assetFile,
  assetPath,
  isValidMountBodyFiles,
  mountPartPath,
  mountPartsErrors,
  weaponPath,
  type IAssetDigest,
  type IGeometryDigest,
  type IMiniatureAsset,
  type IMountBodyFiles,
  type IMountBodyLevel,
  type IMountParts,
  type IMountTrial,
  type IWeaponFiles,
  type MiniatureFile,
  type MountPartFile,
} from '@/components/gameplay/miniatureAssets/pack';

import { digestOf, list, record, text, type Fields } from './contract';
import {
  galleryBundleName,
  mountsBundleName,
  THUMBNAILS_BUNDLE,
  WEAPONS_BUNDLE,
} from './names';
import {
  BundleKind,
  PackCheckError,
  type IExpectedBundle,
  type IGalleryBody,
  type IMountAsset,
  type IPackManifests,
  type IPackMember,
  type IPackWeapons,
} from './types';

/** The pack folders under `public/`, as `assetPath` and `weaponPath` name them. */
export const GALLERY_FOLDER = 'miniatures';
export const MOUNTS_FOLDER = 'miniature-mounts';
export const WEAPONS_FOLDER = 'miniature-weapons';
export const PACK_FOLDERS: readonly string[] = [
  GALLERY_FOLDER,
  MOUNTS_FOLDER,
  WEAPONS_FOLDER,
];
export const MANIFEST_NAME = 'manifest.json';
export {
  galleryBundleName,
  mountsBundleName,
  THUMBNAILS_BUNDLE,
  WEAPONS_BUNDLE,
};

const LEVELS: readonly MiniatureLevel[] = ['board', 'studio'];
const BODY_PART_KINDS: readonly MountPartFile[] = [
  ...LEVELS,
  'boardPieces',
  'studioPieces',
];

/** An id the app's file-name rule accepts, so it can never name a path. */
function ownedId(fields: Fields, key: string, where: string): string {
  const id = text(fields, key, where);
  try {
    assetFile(id, 'board');
  } catch {
    throw new PackCheckError(`${where}.${key} "${id}" is not a safe file name`);
  }
  return id;
}

function geometry(fields: Fields, where: string): IGeometryDigest {
  const triangles = fields.triangles;
  if (typeof triangles !== 'number' || !Number.isSafeInteger(triangles))
    throw new PackCheckError(`${where}.triangles is not a whole number`);
  return { ...digestOf(fields, where), triangles };
}

function mountParts(value: unknown, where: string): IMountParts {
  const parts = record(value, where);
  const body = ownedId(parts, 'body', where);
  const pieces = list(parts, 'pieces', where).map((item, i) => {
    if (typeof item !== 'string' || !item.length)
      throw new PackCheckError(`${where}.pieces[${i}] is not a piece key`);
    return item;
  });
  return { body, pieces };
}

function mountBodyLevel(value: unknown, where: string): IMountBodyLevel {
  const fields = record(value, where);
  return {
    ...digestOf(fields, where),
    surfaceHash: text(fields, 'surfaceHash', where),
  };
}

function mountBodyFiles(value: unknown, where: string): IMountBodyFiles {
  const fields = record(value, where);
  const id = ownedId(fields, 'id', where);
  const body = {
    id,
    baseId: ownedId(fields, 'baseId', where),
    board: mountBodyLevel(fields.board, `${id}.board`),
    studio: mountBodyLevel(fields.studio, `${id}.studio`),
  };
  if (fields.points !== undefined) {
    if (!isValidMountBodyFiles(fields))
      throw new PackCheckError(
        `${id} has its own connection points, so it takes no pieces`,
      );
    return { ...body, points: true };
  }
  return {
    ...body,
    boardPieces: digestOf(
      record(fields.boardPieces, `${id}.boardPieces`),
      `${id}.boardPieces`,
    ),
    studioPieces: digestOf(
      record(fields.studioPieces, `${id}.studioPieces`),
      `${id}.studioPieces`,
    ),
  };
}

function mountTrial(value: unknown, where: string): IMountTrial {
  const trial = record(value, where);
  const hashes = record(trial.surfaceHashes, `${where}.surfaceHashes`);
  return {
    stockId: text(trial, 'stockId', where),
    baseId: ownedId(trial, 'baseId', where),
    rosterHash: text(trial, 'rosterHash', where),
    surfaceHashes: {
      board: text(hashes, 'board', `${where}.surfaceHashes`),
      studio: text(hashes, 'studio', `${where}.surfaceHashes`),
    },
    ...(trial.parts !== undefined
      ? { parts: mountParts(trial.parts, `${where}.parts`) }
      : {}),
  };
}

/** One manifest model as the app's asset record, built from checked fields. */
function asset(value: unknown, where: string): IMiniatureAsset {
  const fields = record(value, where);
  const id = ownedId(fields, 'id', where);
  const part = (kind: string) => record(fields[kind], `${id}.${kind}`);
  const parsed: IMiniatureAsset = {
    id,
    name: text(fields, 'name', id),
    source: text(fields, 'source', id),
    original: text(fields, 'original', id),
    sourceHash: text(fields, 'sourceHash', id),
    board: geometry(part('board'), `${id}.board`),
    studio: geometry(part('studio'), `${id}.studio`),
    thumbnail: digestOf(part('thumbnail'), `${id}.thumbnail`),
  };
  return fields.mountTrial === undefined
    ? parsed
    : {
        ...parsed,
        mountTrial: mountTrial(fields.mountTrial, `${id}.mountTrial`),
      };
}

function unique(ids: readonly string[], what: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new PackCheckError(`${what} "${id}" appears twice`);
    seen.add(id);
  }
}

function parseWeapons(value: unknown): IPackWeapons {
  const where = `${WEAPONS_FOLDER}/${MANIFEST_NAME}`;
  const manifest = record(value, where);
  if (manifest.version !== 1)
    throw new PackCheckError(
      `${where} version must be 1 (got ${String(manifest.version)})`,
    );
  const shapes = list(manifest, 'shapes', where).map(
    (item, i): IWeaponFiles => {
      const fields = record(item, `${where} shape ${i}`);
      const id = ownedId(fields, 'id', `${where} shape ${i}`);
      const level = (kind: MiniatureLevel) =>
        digestOf(record(fields[kind], `${id}.${kind}`), `${id}.${kind}`);
      return { id, board: level('board'), studio: level('studio') };
    },
  );
  unique(
    shapes.map((s) => s.id),
    'Weapon shape',
  );
  const bodies = list(manifest, 'bodies', where).map((item, i) =>
    ownedId(record(item, `${where} body ${i}`), 'id', `${where} body ${i}`),
  );
  return { shapes, bodies };
}

export function parseManifests(
  galleryJson: unknown,
  mountsJson: unknown,
  weaponsJson: unknown,
): IPackManifests {
  const galleryWhere = `${GALLERY_FOLDER}/${MANIFEST_NAME}`;
  const mountsWhere = `${MOUNTS_FOLDER}/${MANIFEST_NAME}`;
  const bodies: IGalleryBody[] = list(
    record(galleryJson, galleryWhere),
    'bodies',
    galleryWhere,
  ).map((value, i) => {
    const where = `${galleryWhere} body ${i}`;
    const body = record(value, where);
    const referenceId = ownedId(body, 'referenceId', where);
    return {
      referenceId,
      models: list(body, 'models', referenceId).map((m, j) =>
        asset(m, `${referenceId} model ${j}`),
      ),
    };
  });
  const mountsRecord = record(mountsJson, mountsWhere);
  const version = mountsRecord.version;
  if (version !== 1 && version !== 2)
    throw new PackCheckError(
      `${mountsWhere} version must be 1 or 2 (got ${String(version)})`,
    );
  const mounts: IMountAsset[] = list(mountsRecord, 'models', mountsWhere).map(
    (value, i) => {
      const parsed = asset(value, `${mountsWhere} model ${i}`);
      if (!parsed.mountTrial)
        throw new PackCheckError(
          `${mountsWhere} ${parsed.id} has no mountTrial`,
        );
      return { ...parsed, mountTrial: parsed.mountTrial };
    },
  );
  const mountBodies: IMountBodyFiles[] =
    mountsRecord.mountBodies !== undefined
      ? list(mountsRecord, 'mountBodies', mountsWhere).map((value, i) =>
          mountBodyFiles(value, `${mountsWhere} mountBody ${i}`),
        )
      : [];
  if (version === 1) {
    if (mountBodies.length)
      throw new PackCheckError(
        `${mountsWhere} version 1 cannot declare mountBodies`,
      );
    for (const m of mounts)
      if (m.mountTrial.parts)
        throw new PackCheckError(
          `${mountsWhere} version 1 mount ${m.id} cannot declare parts`,
        );
  } else {
    const partsErrors = mountPartsErrors({
      version: 2,
      models: mounts,
      mountBodies,
    });
    if (partsErrors.length)
      throw new PackCheckError(
        `${mountsWhere}: ` +
          partsErrors.map((e) => `${e.id}: ${e.reason}`).join('; '),
      );
  }
  unique(
    bodies.map((b) => b.referenceId),
    'Gallery body',
  );
  unique(
    [
      ...bodies.flatMap((b) => b.models).map((m) => assetPath(m, 'board')),
      ...mounts
        .filter((m) => !m.mountTrial.parts)
        .map((m) => assetPath(m, 'board')),
      ...mountBodies.map((b) => mountPartPath(b.id, 'board')),
    ],
    'Model file',
  );
  return {
    bodies,
    mounts,
    mountBodies,
    weapons: parseWeapons(weaponsJson),
  };
}

/** A model file as a bundle member: the app's path without its leading slash. */
const member = (model: IMiniatureAsset, kind: MiniatureFile): IPackMember => {
  const digest: IAssetDigest = model[kind];
  return {
    path: assetPath(model, kind).replace(/^\//, ''),
    sha256: digest.sha256,
    bytes: digest.bytes,
  };
};

const bodyMember = (
  body: IMountBodyFiles,
  kind: MountPartFile,
): IPackMember => {
  const digest: IAssetDigest | undefined = body[kind];
  if (!digest) throw new PackCheckError(`${body.id} has no ${kind}`);
  return {
    path: mountPartPath(body.id, kind).replace(/^\//, ''),
    sha256: digest.sha256,
    bytes: digest.bytes,
  };
};

const meshes = (model: IMiniatureAsset): IPackMember[] =>
  LEVELS.map((kind) => member(model, kind));

const bodyMembers = (body: IMountBodyFiles): IPackMember[] =>
  (body.points ? LEVELS : BODY_PART_KINDS).map((kind) =>
    bodyMember(body, kind),
  );

/** Every gallery and mount model, gallery first. */
export const allAssets = (manifests: IPackManifests): IMiniatureAsset[] => [
  ...manifests.bodies.flatMap((b) => b.models),
  ...manifests.mounts,
];

/** Every file path the manifests name, relative to `public/`. */
export const namedPaths = (manifests: IPackManifests): Set<string> =>
  new Set(
    expectedBundles(manifests).flatMap((b) => b.files.map((f) => f.path)),
  );

/** Gallery bodies carry their own points and stand without any mount. */
const galleryBodies = ({ mountBodies }: IPackManifests) =>
  mountBodies.filter((body) => body.points);

/** Distinct mount base ids in manifest order: mounts, then gallery bodies. */
export const mountBases = (manifests: IPackManifests): string[] => [
  ...new Set([
    ...manifests.mounts.map((m) => m.mountTrial.baseId),
    ...galleryBodies(manifests).map((body) => body.baseId),
  ]),
];

/** Every bundle of the pack, in contract order: gallery, mounts, weapons,
 * thumbnails. */
export function expectedBundles(manifests: IPackManifests): IExpectedBundle[] {
  const gallery = manifests.bodies.map((body) => ({
    name: galleryBundleName(body.referenceId),
    kind: BundleKind.Gallery,
    files: body.models.flatMap(meshes),
  }));
  const bodyById = new Map(manifests.mountBodies.map((b) => [b.id, b]));
  const mounts = mountBases(manifests).map((baseId) => {
    const files: IPackMember[] = [];
    const seenBodies = new Set<string>();
    for (const m of manifests.mounts) {
      if (m.mountTrial.baseId !== baseId) continue;
      if (m.mountTrial.parts) {
        const bodyId = m.mountTrial.parts.body;
        if (!seenBodies.has(bodyId)) {
          seenBodies.add(bodyId);
          const body = bodyById.get(bodyId);
          if (!body)
            throw new PackCheckError(
              `${m.id} references unknown mountBody "${bodyId}"`,
            );
          files.push(...bodyMembers(body));
        }
      } else {
        files.push(...meshes(m));
      }
    }
    for (const body of galleryBodies(manifests))
      if (body.baseId === baseId) files.push(...bodyMembers(body));
    return {
      name: mountsBundleName(baseId),
      kind: BundleKind.Mounts,
      files,
    };
  });
  const { shapes } = manifests.weapons;
  const weapons = {
    name: WEAPONS_BUNDLE,
    kind: BundleKind.Weapons,
    files: shapes.flatMap((shape) =>
      LEVELS.map((level) => ({
        path: weaponPath(shape, level).slice(1),
        ...shape[level],
      })),
    ),
  };
  const thumbnails = {
    name: THUMBNAILS_BUNDLE,
    kind: BundleKind.Thumbnails,
    files: allAssets(manifests).map((m) => member(m, 'thumbnail')),
  };
  return [
    ...gallery,
    ...mounts,
    ...(shapes.length ? [weapons] : []),
    thumbnails,
  ];
}
