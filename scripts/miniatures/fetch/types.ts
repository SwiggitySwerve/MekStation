/**
 * Shapes shared by `npm run miniatures:fetch`. The pin lives in
 * `config/miniature-packs.json`; the index is the pack's `index.json`.
 */
import type {
  IMiniatureAsset,
  IMountBodyFiles,
  IMountTrial,
  IAssetDigest,
} from '@/components/gameplay/miniatureAssets/pack';

/** A file's SHA-256 (lowercase hex) and size in bytes. */
export type IFileDigest = IAssetDigest;

/** `config/miniature-packs.json`. An empty index hash means "not published". */
export interface IPackPin {
  readonly repository: string;
  readonly tag: string;
  readonly baseUrl: string;
  readonly index: IFileDigest;
}

/** One file inside a bundle; `path` is relative to `public/`. */
export interface IPackMember extends IFileDigest {
  readonly path: string;
}

/**
 * One bundle as the index lists it. `sha256` and `bytes` describe the
 * published (encoded) asset; `rawBytes` is its decoded size, which is its
 * members joined end to end.
 */
export interface IIndexBundle extends IFileDigest {
  readonly name: string;
  readonly rawBytes: number;
  readonly files: readonly IPackMember[];
}

/** A pack-2 index, its gallery, mount and thumbnail entries in that order. */
export interface IPackIndex {
  readonly version: 2;
  readonly tag: string;
  readonly encoding: 'br';
  readonly bundles: readonly IIndexBundle[];
}

export enum BundleKind {
  Gallery = 'gallery',
  Mounts = 'mounts',
  Thumbnails = 'thumbnails',
}

/** A bundle as the manifests define it; the index must agree exactly. */
export interface IExpectedBundle {
  readonly name: string;
  readonly kind: BundleKind;
  readonly files: readonly IPackMember[];
}

export interface IGalleryBody {
  readonly referenceId: string;
  readonly models: readonly IMiniatureAsset[];
}

/** A prepared weapon mount: an asset whose `mountTrial` names its base model. */
export interface IMountAsset extends IMiniatureAsset {
  readonly mountTrial: IMountTrial;
}

/** The two committed manifests, reduced to what the fetch needs. */
export interface IPackManifests {
  readonly bodies: readonly IGalleryBody[];
  readonly mounts: readonly IMountAsset[];
  /** Prepared body GLBs and piece libraries for manifest v2 assembled mounts. */
  readonly mountBodies: readonly IMountBodyFiles[];
}

/** No bodies and no thumbnails means everything. */
export interface IFetchRequest {
  /** Gallery `referenceId`s, or null for no body filter. */
  readonly bodies: readonly string[] | null;
  readonly thumbnails: boolean;
}

export interface IFetchPlan {
  readonly everything: boolean;
  readonly bundles: readonly IExpectedBundle[];
}

/** A cut, checked member ready to write. */
export interface IPackFile {
  readonly path: string;
  readonly data: Buffer;
}

/** Where the pack's assets are read from. */
export interface IPackSource {
  readonly label: string;
  read(name: string): Promise<Buffer>;
}

export interface IPackLocation {
  readonly kind: 'folder' | 'url';
  readonly location: string;
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A failed check. The message names the bundle or file. */
export class PackCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackCheckError';
  }
}
