/**
 * The committed manifests are the authority for every fetched file. This
 * reads each model as the app's asset record and derives each bundle's
 * members with the app's own path rule (`assetPath` in miniatureAssets/pack),
 * never from names supplied by the pack.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import {
  assetFile,
  assetPath,
  type IAssetDigest,
  type IGeometryDigest,
  type IMiniatureAsset,
  type IMountTrial,
  type MiniatureFile,
} from '@/components/gameplay/miniatureAssets/pack';

import { digestOf, list, text } from './contract';
import {
  BundleKind,
  PackCheckError,
  type IExpectedBundle,
  type IGalleryBody,
  type IMountAsset,
  type IPackManifests,
  type IPackMember,
} from './types';

/** The two pack folders under `public/`, as `assetPath` names them. */
export const GALLERY_FOLDER = 'miniatures';
export const MOUNTS_FOLDER = 'miniature-mounts';
export const PACK_FOLDERS: readonly string[] = [GALLERY_FOLDER, MOUNTS_FOLDER];
export const MANIFEST_NAME = 'manifest.json';
export const THUMBNAILS_BUNDLE = 'thumbnails.bin';

const MESHES: readonly MiniatureFile[] = ['board', 'studio'];

type Fields = Readonly<Record<string, unknown>>;

function record(value: unknown, where: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new PackCheckError(`${where} is not an object`);
  return value as Fields;
}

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

export function parseManifests(
  galleryJson: unknown,
  mountsJson: unknown,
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
  const mounts: IMountAsset[] = list(
    record(mountsJson, mountsWhere),
    'models',
    mountsWhere,
  ).map((value, i) => {
    const parsed = asset(value, `${mountsWhere} model ${i}`);
    if (!parsed.mountTrial)
      throw new PackCheckError(`${mountsWhere} ${parsed.id} has no mountTrial`);
    return { ...parsed, mountTrial: parsed.mountTrial };
  });
  unique(
    bodies.map((b) => b.referenceId),
    'Gallery body',
  );
  unique(
    [...bodies.flatMap((b) => b.models), ...mounts].map((m) =>
      assetPath(m, 'board'),
    ),
    'Model file',
  );
  return { bodies, mounts };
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

const meshes = (model: IMiniatureAsset): IPackMember[] =>
  MESHES.map((kind) => member(model, kind));

/** Every model both manifests describe, gallery first. */
export const allAssets = (manifests: IPackManifests): IMiniatureAsset[] => [
  ...manifests.bodies.flatMap((b) => b.models),
  ...manifests.mounts,
];

/** Every file path both manifests name, relative to `public/`. */
export const namedPaths = (manifests: IPackManifests): Set<string> =>
  new Set(
    expectedBundles(manifests).flatMap((b) => b.files.map((f) => f.path)),
  );

/** Distinct mount base ids in manifest order. */
export const mountBases = (manifests: IPackManifests): string[] => [
  ...new Set(manifests.mounts.map((m) => m.mountTrial.baseId)),
];

export const galleryBundleName = (referenceId: string): string =>
  `gallery-${referenceId}.bin`;

export const mountsBundleName = (baseId: string): string =>
  `mounts-${baseId}.bin`;

/** Every bundle of the pack, in contract order: gallery, mounts, thumbnails. */
export function expectedBundles(manifests: IPackManifests): IExpectedBundle[] {
  const gallery = manifests.bodies.map((body) => ({
    name: galleryBundleName(body.referenceId),
    kind: BundleKind.Gallery,
    files: body.models.flatMap(meshes),
  }));
  const mounts = mountBases(manifests).map((baseId) => ({
    name: mountsBundleName(baseId),
    kind: BundleKind.Mounts,
    files: manifests.mounts
      .filter((m) => m.mountTrial.baseId === baseId)
      .flatMap(meshes),
  }));
  const thumbnails = {
    name: THUMBNAILS_BUNDLE,
    kind: BundleKind.Thumbnails,
    files: allAssets(manifests).map((m) => member(m, 'thumbnail')),
  };
  return [...gallery, ...mounts, thumbnails];
}
