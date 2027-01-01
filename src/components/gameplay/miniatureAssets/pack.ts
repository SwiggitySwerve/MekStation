/**
 * A fixed appearance is selected by a canonical design ID within a specific
 * workshop body. It carries no armament data or simulation authority.
 */
import type { IMiniatureIdentity, MiniatureLevel } from './format';

export interface IMiniatureCredit {
  readonly title: string;
  readonly author: string;
  /** Whose design `author` adapted, where the source says so. */
  readonly originalAuthor?: string;
  readonly listing: string;
  readonly license: string;
  /** 'changes' on an adaptation whose source states other terms: `license`
   * then covers only the changes, and `note` states the source's own terms. */
  readonly licenseCovers?: 'changes';
  readonly note?: string;
}
export interface IAssetDigest {
  readonly sha256: string;
  readonly bytes: number;
}
export interface IGeometryDigest extends IAssetDigest {
  readonly triangles: number;
}
/** Runtime assembly reference for a prepared weapon mount (manifest v2). */
export interface IMountParts {
  readonly body: string;
  readonly pieces: readonly string[];
}
/** Prepared body level digest plus its bare surface hash for identity checks. */
export interface IMountBodyLevel extends IAssetDigest {
  readonly surfaceHash: string;
}
/** Shared bare body and per-level piece library digests (manifest v2). */
export interface IMountBodyFiles {
  readonly id: string;
  readonly baseId: string;
  readonly board: IMountBodyLevel;
  readonly studio: IMountBodyLevel;
  /** The guns of prepared mounts. Both or neither. */
  readonly boardPieces?: IAssetDigest;
  readonly studioPieces?: IAssetDigest;
  /** A gallery body: its two files carry its connection points, and the game
   * draws every gun on them, so it has no pieces. */
  readonly points?: true;
}
/** Prepared variants are local adaptations of a specific gallery model.
 * Each input GLB identifies its assembled surfaces independently of the STL. */
export interface IMountTrial {
  readonly stockId: string;
  readonly baseId: string;
  readonly rosterHash: string;
  readonly surfaceHashes: Readonly<Record<MiniatureLevel, string>>;
  /** Non-weapon items the print physically shows, such as TAG. Each must be
   * among the viewer's recorded fittings before the mount may load. */
  readonly depicted?: readonly {
    readonly family: string;
    readonly name: string;
    readonly location: string;
  }[];
  /** Present in manifest v2 when the mount assembles from shared parts. */
  readonly parts?: IMountParts;
}
export interface IMiniatureAsset {
  readonly id: string;
  readonly name: string;
  readonly source: string;
  readonly original: string;
  /** Hash of the primary print. A paired part has its own source hash. */
  readonly sourceHash: string;
  readonly attachment?: { readonly original: string; readonly sha256: string };
  /** Maker-described variant, without any assertion about the visible equipment. */
  readonly designId?: string;
  /** A body modelled without any guns, so it shows none of a design's. */
  readonly unarmed?: boolean;
  /** Stock designs that use this arm or cockpit layout instead of the shared body. */
  readonly automaticFor?: readonly string[];
  /** Reviewed reduction and damage plan of a stock armor body. */
  readonly armorHash?: string;
  readonly mountTrial?: IMountTrial;
  readonly board: IGeometryDigest;
  readonly studio: IGeometryDigest;
  readonly thumbnail: IAssetDigest;
}
export interface IMiniatureBody {
  readonly chassis: string;
  readonly tonnage: number;
  readonly referenceId: string;
  readonly variantIds: readonly string[];
  /** These canonical units adapt to empty combat weapon lists. */
  readonly emptyRosterIds?: readonly string[];
  readonly defaultModel: string;
  readonly models: readonly IMiniatureAsset[];
}
export interface IMiniaturePack {
  readonly version: number;
  readonly changes: string;
  readonly sources: Readonly<Record<string, IMiniatureCredit>>;
  readonly bodies: readonly IMiniatureBody[];
  readonly mountBodies?: readonly IMountBodyFiles[];
}
export interface IMountManifest {
  readonly version: number;
  readonly models: readonly IMiniatureAsset[];
  readonly mountBodies?: readonly IMountBodyFiles[];
}
export type MountPartsSource =
  | (Pick<IMountManifest, 'models' | 'mountBodies'> & {
      readonly version?: number;
    })
  | (Pick<IMiniaturePack, 'bodies' | 'mountBodies'> & {
      readonly version?: number;
    });
export function licenseLabel(url: string): string {
  const match =
    /^https:\/\/creativecommons\.org\/(?:licenses\/(by(?:-nc)?(?:-sa)?)|publicdomain\/zero)\/(\d\.\d)\/$/.exec(
      url,
    );
  return match
    ? (match[1] ? 'CC ' + match[1].toUpperCase() : 'CC0') + ' ' + match[2]
    : 'License';
}
export type MiniatureFile = MiniatureLevel | 'thumbnail';
export type MountPartFile = MiniatureLevel | 'boardPieces' | 'studioPieces';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function assetFile(id: string, kind: MiniatureFile): string {
  if (!SLUG.test(id)) throw Error('Invalid miniature name');
  return id + (kind === 'thumbnail' ? '.webp' : '.' + kind + '.glb');
}
export function mountPartFile(bodyId: string, kind: MountPartFile): string {
  if (!SLUG.test(bodyId)) throw Error('Invalid miniature name');
  if (kind === 'boardPieces') return bodyId + '.board.pieces.bin';
  if (kind === 'studioPieces') return bodyId + '.studio.pieces.bin';
  return bodyId + '.' + kind + '.glb';
}
export function mountPartPath(bodyId: string, kind: MountPartFile): string {
  return '/miniature-mounts/' + mountPartFile(bodyId, kind);
}
/** A weapon model of its own, for the bodies with connection points. */
export interface IWeaponFiles {
  readonly id: string;
  readonly board: IAssetDigest;
  readonly studio: IAssetDigest;
}
export function weaponPath(shape: IWeaponFiles, level: MiniatureLevel): string {
  return '/miniature-weapons/' + assetFile(shape.id, level);
}
export function weaponUrl(shape: IWeaponFiles, level: MiniatureLevel): string {
  return weaponPath(shape, level) + '?v=' + shape[level].sha256.slice(0, 16);
}
export function assetIdentity(
  asset: IMiniatureAsset,
  level: MiniatureLevel,
): IMiniatureIdentity {
  return {
    id: asset.id,
    sourceHash: asset.mountTrial?.surfaceHashes[level] ?? asset.sourceHash,
    level,
  };
}
export function assetPath(asset: IMiniatureAsset, kind: MiniatureFile): string {
  return (
    (asset.mountTrial ? '/miniature-mounts/' : '/miniatures/') +
    assetFile(asset.id, kind)
  );
}
export function assetUrl(asset: IMiniatureAsset, kind: MiniatureFile): string {
  return assetPath(asset, kind) + '?v=' + asset[kind].sha256.slice(0, 16);
}

type UnknownFields = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is UnknownFields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isAssetDigest(value: unknown): value is IAssetDigest {
  return (
    isRecord(value) &&
    isNonEmptyString(value.sha256) &&
    typeof value.bytes === 'number' &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes >= 0
  );
}

function isMountBodyLevel(value: unknown): value is IMountBodyLevel {
  return (
    isRecord(value) &&
    isNonEmptyString(value.surfaceHash) &&
    isAssetDigest(value)
  );
}

export function isValidMountBodyFiles(
  value: unknown,
): value is IMountBodyFiles {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.id) ||
    !SLUG.test(value.id) ||
    !isNonEmptyString(value.baseId) ||
    !SLUG.test(value.baseId)
  ) {
    return false;
  }
  const pieces = [value.boardPieces, value.studioPieces];
  return (
    isMountBodyLevel(value.board) &&
    isMountBodyLevel(value.studio) &&
    (value.points === undefined
      ? pieces.every(isAssetDigest)
      : value.points === true && pieces.every((p) => p === undefined))
  );
}

export function isValidMountParts(value: unknown): value is IMountParts {
  return (
    isRecord(value) &&
    isNonEmptyString(value.body) &&
    SLUG.test(value.body) &&
    Array.isArray(value.pieces) &&
    value.pieces.length > 0 &&
    value.pieces.every((p) => isNonEmptyString(p))
  );
}

export enum MountPartsErrorReason {
  MalformedBody = 'malformed-body',
  DuplicateBody = 'duplicate-body',
  PartsInV1 = 'parts-in-v1',
  MalformedParts = 'malformed-parts',
  UnknownBody = 'unknown-body',
  BodyBaseMismatch = 'body-base-mismatch',
  BodyIdCollision = 'body-id-collision',
}

export interface IMountPartsError {
  readonly id: string;
  readonly reason: MountPartsErrorReason;
}

/** Shared by the catalog (drop) and fetch (refuse). Returns [] when valid. */
export function mountPartsErrors(
  pack: MountPartsSource,
): readonly IMountPartsError[] {
  const errors: IMountPartsError[] = [];
  const rawBodies: readonly unknown[] = Array.isArray(pack.mountBodies)
    ? pack.mountBodies
    : [];
  const bodyCounts = new Map<string, number>();
  for (const entry of rawBodies) {
    if (isRecord(entry) && isNonEmptyString(entry.id)) {
      bodyCounts.set(entry.id, (bodyCounts.get(entry.id) ?? 0) + 1);
    }
  }
  const validBodies = new Map<string, IMountBodyFiles>();
  for (const entry of rawBodies) {
    const id = isRecord(entry) && isNonEmptyString(entry.id) ? entry.id : '?';
    if (!isValidMountBodyFiles(entry)) {
      errors.push({ id, reason: MountPartsErrorReason.MalformedBody });
      continue;
    }
    if ((bodyCounts.get(entry.id) ?? 0) > 1) {
      errors.push({
        id: entry.id,
        reason: MountPartsErrorReason.DuplicateBody,
      });
      continue;
    }
    validBodies.set(entry.id, entry);
  }

  const models: readonly IMiniatureAsset[] =
    'models' in pack ? pack.models : pack.bodies.flatMap((body) => body.models);
  for (const model of models) {
    const reportCollision = () => {
      if (validBodies.has(model.id)) {
        errors.push({
          id: model.id,
          reason: MountPartsErrorReason.BodyIdCollision,
        });
      }
    };
    const trial = model.mountTrial;
    if (!trial || trial.parts === undefined) {
      reportCollision();
      continue;
    }
    if (pack.version === 1) {
      errors.push({ id: model.id, reason: MountPartsErrorReason.PartsInV1 });
      continue;
    }
    if (!isValidMountParts(trial.parts)) {
      errors.push({
        id: model.id,
        reason: MountPartsErrorReason.MalformedParts,
      });
      continue;
    }
    const body = validBodies.get(trial.parts.body);
    if (!body) {
      errors.push({ id: model.id, reason: MountPartsErrorReason.UnknownBody });
      continue;
    }
    if (body.points) {
      errors.push({
        id: model.id,
        reason: MountPartsErrorReason.MalformedParts,
      });
      continue;
    }
    if (body.baseId !== trial.baseId) {
      errors.push({
        id: model.id,
        reason: MountPartsErrorReason.BodyBaseMismatch,
      });
      continue;
    }
    reportCollision();
  }
  return errors;
}
