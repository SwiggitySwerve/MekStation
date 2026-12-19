/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { logger } from '@/utils/logger';

import type { IMiniatureAsset, IMountBodyFiles } from './pack';

import trials from '../../../../public/miniature-mounts/manifest.json';
import { isDepictedList } from './depicted';
import { galleryPrintIds, modelBody } from './gallery';
import { assetFile, mountPartsErrors, MountPartsErrorReason } from './pack';

export { modelBody, modelCredit } from './gallery';

/** The appearance value of the procedural "Fitted equipment" option. */
const fittedChoice = 'fitted';
/** Ids a mount may never take: the fitted option and every gallery print,
 * whatever body it belongs to, because appearance values and part names
 * are keyed by asset id alone. */
const takenIds: ReadonlySet<string> = new Set([
  fittedChoice,
  ...galleryPrintIds(),
]);

/** Why a generated weapon mount was left out. Players keep the gallery print. */
export enum MountRejection {
  UnsupportedManifest = 'unsupported-manifest',
  Malformed = 'malformed',
  UnknownDesign = 'unknown-design',
  UnknownBase = 'unknown-base',
  SourceMismatch = 'source-mismatch',
  NameCollision = 'name-collision',
  DuplicateId = 'duplicate-id',
  DuplicateDesign = 'duplicate-design',
  UnknownBody = 'unknown-body',
  BodyBaseMismatch = 'body-base-mismatch',
}
export interface IRejectedAssembly {
  readonly id: string;
  readonly stockId?: string;
  readonly reason: MountRejection;
}
export interface IMountCatalog {
  readonly byDesign: ReadonlyMap<string, IMiniatureAsset>;
  readonly bodiesById: ReadonlyMap<string, IMountBodyFiles>;
  readonly rejected: readonly IRejectedAssembly[];
}
interface IAcceptedMount {
  readonly asset: IMiniatureAsset;
  readonly stockId: string;
}
type Checked = IAcceptedMount | { readonly rejected: IRejectedAssembly };

type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasText = (value: Fields, keys: readonly string[]) =>
  keys.every((key) => typeof value[key] === 'string');
function isDigest(value: unknown, geometry: boolean): boolean {
  return (
    isFields(value) &&
    typeof value.sha256 === 'string' &&
    typeof value.bytes === 'number' &&
    (!geometry || typeof value.triangles === 'number')
  );
}
function servable(id: string): boolean {
  try {
    assetFile(id, 'thumbnail');
    return true;
  } catch {
    return false;
  }
}

function partsReasonToRejection(reason: MountPartsErrorReason): MountRejection {
  switch (reason) {
    case MountPartsErrorReason.PartsInV1:
    case MountPartsErrorReason.MalformedParts:
    case MountPartsErrorReason.MalformedBody:
    case MountPartsErrorReason.DuplicateBody:
      return MountRejection.Malformed;
    case MountPartsErrorReason.UnknownBody:
      return MountRejection.UnknownBody;
    case MountPartsErrorReason.BodyBaseMismatch:
      return MountRejection.BodyBaseMismatch;
    case MountPartsErrorReason.BodyIdCollision:
      return MountRejection.NameCollision;
  }
}

/** Common per-entry validation for manifest versions 1 and 2. Part/body
 * cross-references are delegated to the single owner `mountPartsErrors`. */
function readEntry(entry: unknown): Checked {
  const id = isFields(entry) && typeof entry.id === 'string' ? entry.id : '?';
  const trial = isFields(entry) ? entry.mountTrial : undefined;
  const stockId =
    isFields(trial) && typeof trial.stockId === 'string'
      ? trial.stockId
      : undefined;
  const reject = (reason: MountRejection): Checked => ({
    rejected: stockId ? { id, stockId, reason } : { id, reason },
  });
  if (
    !isFields(entry) ||
    !hasText(entry, ['id', 'name', 'source', 'sourceHash', 'original']) ||
    !isFields(trial) ||
    !hasText(trial, ['stockId', 'baseId', 'rosterHash']) ||
    !isFields(trial.surfaceHashes) ||
    !hasText(trial.surfaceHashes, ['board', 'studio']) ||
    (trial.depicted !== undefined && !isDepictedList(trial.depicted)) ||
    !isDigest(entry.board, true) ||
    !isDigest(entry.studio, true) ||
    !isDigest(entry.thumbnail, false) ||
    !servable(id)
  )
    return reject(MountRejection.Malformed);
  // The shape is checked field by field above.
  const asset = entry as unknown as IMiniatureAsset;
  const body = stockId === undefined ? undefined : modelBody(stockId);
  if (!stockId || !body) return reject(MountRejection.UnknownDesign);
  const base = body.models.find((m) => m.id === trial.baseId);
  if (!base) return reject(MountRejection.UnknownBase);
  if (base.sourceHash !== asset.sourceHash || base.source !== asset.source)
    return reject(MountRejection.SourceMismatch);
  if (takenIds.has(asset.id)) return reject(MountRejection.NameCollision);
  return { asset, stockId };
}

function readEntries(manifest: unknown):
  | {
      readonly version: 1 | 2;
      readonly entries: readonly Checked[];
      readonly rawBodies: readonly unknown[];
    }
  | undefined {
  if (!isFields(manifest) || !Array.isArray(manifest.models)) return;
  if (manifest.version === 1) {
    return {
      version: 1,
      entries: manifest.models.map(readEntry),
      rawBodies: [],
    };
  }
  if (manifest.version === 2) {
    if (
      manifest.mountBodies !== undefined &&
      !Array.isArray(manifest.mountBodies)
    )
      return;
    return {
      version: 2,
      entries: manifest.models.map(readEntry),
      rawBodies: (manifest.mountBodies ?? []) as readonly unknown[],
    };
  }
  return;
}

/** Never throws: a page that imports the catalog must keep the gallery when
 * one generated entry is stale. A design or asset id claimed twice is
 * ambiguous, so every claimant is dropped. */
export function readMountManifest(manifest: unknown): IMountCatalog {
  const parsed = readEntries(manifest);
  if (!parsed)
    return {
      byDesign: new Map(),
      bodiesById: new Map(),
      rejected: [
        { id: 'manifest', reason: MountRejection.UnsupportedManifest },
      ],
    };
  const { version, entries, rawBodies } = parsed;
  const rejected: IRejectedAssembly[] = [];
  const structurallyValid: IAcceptedMount[] = [];
  for (const entry of entries)
    if ('asset' in entry) structurallyValid.push(entry);
    else rejected.push(entry.rejected);

  // Exclude mount body IDs that collide with gallery print / fitted IDs
  // before running the single shared parts validator (`mountPartsErrors`).
  const allowedRawBodies = rawBodies.filter(
    (entry) =>
      !(
        isFields(entry) &&
        typeof entry.id === 'string' &&
        takenIds.has(entry.id)
      ),
  );
  const partsErrors = mountPartsErrors({
    version,
    models: structurallyValid.map((item) => item.asset),
    mountBodies: allowedRawBodies as unknown as readonly IMountBodyFiles[],
  });
  const badBodyIds = new Set<string>();
  const modelPartsErrors = new Map<string, MountPartsErrorReason>();
  for (const err of partsErrors) {
    if (
      err.reason === MountPartsErrorReason.MalformedBody ||
      err.reason === MountPartsErrorReason.DuplicateBody
    ) {
      badBodyIds.add(err.id);
    } else if (!modelPartsErrors.has(err.id)) {
      modelPartsErrors.set(err.id, err.reason);
    }
  }
  const bodiesById = new Map<string, IMountBodyFiles>();
  for (const entry of allowedRawBodies) {
    if (
      isFields(entry) &&
      typeof entry.id === 'string' &&
      !badBodyIds.has(entry.id)
    ) {
      bodiesById.set(entry.id, entry as unknown as IMountBodyFiles);
    }
  }

  const accepted: IAcceptedMount[] = [];
  for (const item of structurallyValid) {
    const partsErr = modelPartsErrors.get(item.asset.id);
    if (partsErr) {
      rejected.push({
        id: item.asset.id,
        stockId: item.stockId,
        reason: partsReasonToRejection(partsErr),
      });
    } else {
      accepted.push(item);
    }
  }

  const ids = new Map<string, number>();
  const designs = new Map<string, number>();
  for (const { asset, stockId } of accepted) {
    ids.set(asset.id, (ids.get(asset.id) ?? 0) + 1);
    designs.set(stockId, (designs.get(stockId) ?? 0) + 1);
  }
  const byDesign = new Map<string, IMiniatureAsset>();
  for (const { asset, stockId } of accepted) {
    if ((ids.get(asset.id) ?? 0) > 1)
      rejected.push({
        id: asset.id,
        stockId,
        reason: MountRejection.DuplicateId,
      });
    else if ((designs.get(stockId) ?? 0) > 1)
      rejected.push({
        id: asset.id,
        stockId,
        reason: MountRejection.DuplicateDesign,
      });
    else byDesign.set(stockId, asset);
  }
  return { byDesign, bodiesById, rejected };
}

// A base print may serve many designs. A mount belongs to just one.
const mounts = readMountManifest(trials);
for (const rejection of mounts.rejected)
  logger.warn('Weapon mount skipped: ' + rejection.id, rejection);

/** Every generated entry the catalog left out, with its reason. */
export function rejectedAssemblies(): readonly IRejectedAssembly[] {
  return mounts.rejected;
}

/** Approved weapon mounts by stock design id. */
export function weaponMounts(): ReadonlyMap<string, IMiniatureAsset> {
  return mounts.byDesign;
}

/** Prepared body files by body id (manifest version 2). */
export function mountBody(bodyId: string): IMountBodyFiles | undefined {
  return mounts.bodiesById.get(bodyId);
}

/** Prepared body files by base gallery asset id (manifest version 2). */
export function mountBodyForBase(baseId: string): IMountBodyFiles | undefined {
  for (const body of mounts.bodiesById.values()) {
    if (body.baseId === baseId) return body;
  }
  return undefined;
}

export function armMountTrial(designId: string): IMiniatureAsset | undefined {
  return mounts.byDesign.get(designId);
}

export function availableModels(
  designId: string,
  tonnage?: number,
  referenceId?: string,
): readonly IMiniatureAsset[] {
  const body = modelBody(designId, tonnage, referenceId);
  if (!body) return [];
  const trial = armMountTrial(designId);
  return trial ? [trial, ...body.models] : body.models;
}

export function stockModel(
  designId: string,
  choice?: string,
  tonnage?: number,
  referenceId?: string,
): IMiniatureAsset | undefined {
  const body = modelBody(designId, tonnage, referenceId);
  if (!body) return;
  const trial = armMountTrial(designId);
  if (trial && choice === trial.id) return trial;
  return (
    body.models.find((m) => m.id === choice) ??
    body.models.find((m) => m.designId === designId) ??
    body.models.find((m) => m.id === body.defaultModel)
  );
}
