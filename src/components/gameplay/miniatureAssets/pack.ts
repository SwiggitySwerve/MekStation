/**
 * A fixed appearance is selected by a canonical design ID within a specific
 * workshop body. It carries no armament data or simulation authority.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureIdentity, MiniatureLevel } from './format';

export interface IMiniatureCredit {
  readonly title: string;
  readonly author: string;
  readonly listing: string;
  readonly license: string;
  readonly note?: string;
}
export interface IAssetDigest {
  readonly sha256: string;
  readonly bytes: number;
}
export interface IGeometryDigest extends IAssetDigest {
  readonly triangles: number;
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
}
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
export function assetFile(id: string, kind: MiniatureFile): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
    throw Error('Invalid miniature name');
  return id + (kind === 'thumbnail' ? '.webp' : '.' + kind + '.glb');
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
