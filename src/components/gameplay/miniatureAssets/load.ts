/**
 * Shared on-demand loads for the boards and workshop. An individual
 * subscription may be cancelled without invalidating another visible copy.
 */
import { sha256 } from '@/utils/events/hashUtils';

import type { IWeaponShape } from '../miniatureSwaps/fittings';
import type {
  IMiniatureIdentity,
  IMiniatureSurface,
  MiniatureLevel,
} from './format';
import type { IAssetDigest, IMiniatureAsset, IMountBodyFiles } from './pack';
import type { IPieceLibrary } from './pieceLibrary';

import {
  assembleMount,
  assembleMountSurfaces,
  type IMountAssemblyInput,
} from './assembleMount';
import { mountBody } from './catalog';
import { decodeBody, decodeMiniature, decodeSurfaces } from './decode';
import { assetIdentity, assetUrl, mountPartPath, weaponUrl } from './pack';
import { decodePieceLibrary } from './pieceLibrary';

type Model = Readonly<ReturnType<typeof decodeMiniature>>;
type FetchAsset = (
  path: string,
  init: { signal: AbortSignal; mode: 'same-origin'; redirect: 'error' },
) => Promise<
  Pick<Response, 'ok' | 'arrayBuffer'> & { readonly status?: number }
>;
type BodyLookup = (bodyId: string) => IMountBodyFiles | undefined;

export interface IModelLoader {
  (
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<Model | undefined>;
  readonly loadAssetSurfaces: (
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ) => Promise<readonly IMiniatureSurface[] | undefined>;
  readonly loadBody: (
    body: IMountBodyFiles,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ) => Promise<ReturnType<typeof decodeBody> | undefined>;
  readonly loadBodySurfaces: (
    body: IMountBodyFiles,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ) => Promise<readonly IMiniatureSurface[] | undefined>;
  /** Asks again for weapon files which were not there. */
  readonly forgetMissing: () => void;
  readonly loadWeapon: (
    shape: IWeaponShape,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ) => Promise<readonly IMiniatureSurface[] | undefined>;
}

interface ILoad<T> {
  readonly controller: AbortController;
  readonly pending: Promise<T>;
  readers: number;
}

async function fetchVerifiedBytes(
  get: FetchAsset,
  url: string,
  expected: IAssetDigest,
  label: string,
  signal: AbortSignal,
  onMissing?: () => void,
): Promise<ArrayBuffer> {
  const response = await get(url, {
    mode: 'same-origin',
    redirect: 'error',
    signal,
  });
  if (response.status === 404) onMissing?.();
  if (!response.ok) throw Error('Unavailable ' + label);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== expected.bytes) {
    throw Error('Miniature integrity mismatch for ' + label);
  }
  const actual = await sha256(bytes);
  signal.throwIfAborted();
  if (actual !== expected.sha256) {
    throw Error('Miniature integrity mismatch for ' + label);
  }
  return bytes;
}

function createSharedCache<T>(
  limits: Readonly<Record<MiniatureLevel, number>>,
) {
  const jobs = new Map<string, ILoad<T>>();
  const recent: Readonly<Record<MiniatureLevel, Map<string, T>>> = {
    board: new Map<string, T>(),
    studio: new Map<string, T>(),
  };

  return function load(
    key: string,
    level: MiniatureLevel,
    read: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined);
    const cache = recent[level];
    const hit = cache.get(key);
    if (hit !== undefined) {
      cache.delete(key);
      cache.set(key, hit);
      return Promise.resolve(hit);
    }
    let job = jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const pending = read(controller.signal)
        .then((value) => {
          if (controller.signal.aborted) throw controller.signal.reason;
          cache.set(key, value);
          if (cache.size > limits[level])
            cache.delete(cache.keys().next().value!);
          return value;
        })
        .finally(() => {
          clearTimeout(timer);
          // A refused file's body is never read. Left open it keeps the
          // request in flight, and behind the service worker the page then
          // never goes idle. A finished request is unaffected.
          controller.abort();
          if (jobs.get(key)?.controller === controller) jobs.delete(key);
        });
      job = { controller, pending, readers: 0 };
      jobs.set(key, job);
    }
    const active = job;
    active.readers++;
    return new Promise((resolve, reject) => {
      const cancel = () => {
        if (--active.readers === 0) {
          if (jobs.get(key) === active) jobs.delete(key);
          active.controller.abort();
        }
        resolve(undefined);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      const done = () => signal?.removeEventListener('abort', cancel);
      void active.pending.then(
        (value) => {
          done();
          resolve(value);
        },
        (error) => {
          done();
          reject(error);
        },
      );
    });
  };
}

function mountPartUrl(
  bodyId: string,
  kind: MiniatureLevel | 'boardPieces' | 'studioPieces',
  digest: IAssetDigest,
): string {
  return mountPartPath(bodyId, kind) + '?v=' + digest.sha256.slice(0, 16);
}

export function createModelLoader(
  get: FetchAsset,
  bodyFor: BodyLookup = mountBody,
): IModelLoader {
  // Keep common battle pieces. Only the active workshop needs fine meshes.
  const models = createSharedCache<Model>({ board: 24, studio: 3 });
  // Bounded raw-surface cache for real-artist segmentation & custom assembly.
  const assetSurfaceCache = createSharedCache<readonly IMiniatureSurface[]>({
    board: 12,
    studio: 3,
  });
  // Bounded per-base caches for verified bare bodies and piece libraries.
  const bodies = createSharedCache<ReturnType<typeof decodeBody>>({
    board: 4,
    studio: 2,
  });
  const libraries = createSharedCache<IPieceLibrary>({ board: 4, studio: 2 });

  // Weapon models are small, and a battle or an edited design needs many.
  const weapons = createSharedCache<readonly IMiniatureSurface[]>({
    board: 64,
    studio: 24,
  });
  // An install can lack them all. A file which is not there is asked for once,
  // not again for each unit, lost arm or edit.
  const missing = new Set<string>();

  function loadWeaponImpl(
    shape: IWeaponShape,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<readonly IMiniatureSurface[] | undefined> {
    const { id, sourceHash } = shape;
    const url = weaponUrl(shape, level);
    return weapons(
      url,
      level,
      async (innerSignal) => {
        if (missing.has(url)) throw Error('Unavailable weapon ' + id);
        const bytes = await fetchVerifiedBytes(
          get,
          url,
          shape[level],
          'weapon ' + id,
          innerSignal,
          () => missing.add(url),
        );
        return decodeSurfaces(bytes, { id, sourceHash, level });
      },
      signal,
    );
  }

  async function loadBodySurfacesImpl(
    bodyFiles: IMountBodyFiles,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<readonly IMiniatureSurface[] | undefined> {
    return (await loadBodyImpl(bodyFiles, level, signal))?.surfaces;
  }

  function loadBodyImpl(
    bodyFiles: IMountBodyFiles,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<ReturnType<typeof decodeBody> | undefined> {
    const bodyDigest = bodyFiles[level];
    const bodyUrl = mountPartUrl(bodyFiles.id, level, bodyDigest);
    return bodies(
      bodyUrl,
      level,
      async (innerSignal) => {
        const bytes = await fetchVerifiedBytes(
          get,
          bodyUrl,
          bodyDigest,
          'mount body ' + bodyFiles.id,
          innerSignal,
        );
        return decodeBody(bytes, {
          id: bodyFiles.id,
          sourceHash: bodyDigest.surfaceHash,
          level,
        });
      },
      signal,
    );
  }

  function loadLibrary(
    bodyFiles: IMountBodyFiles,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<IPieceLibrary | undefined> {
    const piecesKind = level === 'board' ? 'boardPieces' : 'studioPieces';
    const piecesDigest = bodyFiles[piecesKind];
    if (!piecesDigest)
      return Promise.reject(Error('No piece library for ' + bodyFiles.id));
    const piecesUrl = mountPartUrl(bodyFiles.id, piecesKind, piecesDigest);
    return libraries(
      piecesUrl,
      level,
      async (innerSignal) => {
        const bytes = await fetchVerifiedBytes(
          get,
          piecesUrl,
          piecesDigest,
          'piece library ' + bodyFiles.id,
          innerSignal,
        );
        return decodePieceLibrary(bytes, {
          bodyId: bodyFiles.id,
          level,
        });
      },
      signal,
    );
  }

  async function resolveAssembledPartsInputs(
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal: AbortSignal,
  ): Promise<IMountAssemblyInput> {
    const trial = asset.mountTrial!;
    const parts = trial.parts!;
    const bodyFiles = bodyFor(parts.body);
    if (!bodyFiles || bodyFiles.baseId !== trial.baseId) {
      throw Error('Unavailable mount body ' + parts.body);
    }
    const [bodySurfaces, library] = await Promise.all([
      loadBodySurfacesImpl(bodyFiles, level, signal),
      loadLibrary(bodyFiles, level, signal),
    ]);
    signal.throwIfAborted();
    if (!bodySurfaces || !library) {
      throw Error('Aborted mount assembly for ' + asset.id);
    }
    return {
      mountId: asset.id,
      level,
      body: bodySurfaces,
      library,
      pieces: parts.pieces,
      surfaceHash: trial.surfaceHashes[level],
    };
  }

  async function readCompleteModel<T>(
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal: AbortSignal,
    decode: (bytes: ArrayBuffer, identity: IMiniatureIdentity) => T,
  ): Promise<T> {
    const bytes = await fetchVerifiedBytes(
      get,
      assetUrl(asset, level),
      asset[level],
      'miniature ' + asset.id,
      signal,
    );
    return decode(bytes, assetIdentity(asset, level));
  }

  function loadAssetSurfacesImpl(
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<readonly IMiniatureSurface[] | undefined> {
    const key = assetUrl(asset, level);
    const read = asset.mountTrial?.parts
      ? async (innerSignal: AbortSignal) =>
          assembleMountSurfaces(
            await resolveAssembledPartsInputs(asset, level, innerSignal),
          )
      : (innerSignal: AbortSignal) =>
          readCompleteModel(asset, level, innerSignal, decodeSurfaces);
    return assetSurfaceCache(key, level, read, signal);
  }

  const load = function load(
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<Model | undefined> {
    const key = assetUrl(asset, level);
    const read = asset.mountTrial?.parts
      ? async (innerSignal: AbortSignal) =>
          assembleMount(
            await resolveAssembledPartsInputs(asset, level, innerSignal),
          )
      : (innerSignal: AbortSignal) =>
          readCompleteModel(asset, level, innerSignal, decodeMiniature);
    return models(key, level, read, signal);
  } as IModelLoader;

  Object.defineProperties(load, {
    loadAssetSurfaces: { value: loadAssetSurfacesImpl, enumerable: true },
    loadBody: { value: loadBodyImpl, enumerable: true },
    loadBodySurfaces: { value: loadBodySurfacesImpl, enumerable: true },
    loadWeapon: { value: loadWeaponImpl, enumerable: true },
    forgetMissing: { value: () => missing.clear(), enumerable: true },
  });

  return load;
}

export const loadModel = createModelLoader((url, init) => fetch(url, init));

/** For a retry by hand, and once the desktop app has fetched its models. */
export const forgetMissingWeapons = (): void => loadModel.forgetMissing();
if (typeof window !== 'undefined')
  window.addEventListener('mekstation:miniatures-ready', forgetMissingWeapons);

/** Fetches, SHA-256 verifies, and decodes raw unnormalized surfaces for a
 * gallery print, complete mount, or v2 assembled mount using the bounded cache. */
export function loadAssetSurfaces(
  asset: IMiniatureAsset,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<readonly IMiniatureSurface[] | undefined> {
  return loadModel.loadAssetSurfaces(asset, level, signal);
}

/** Fetches, SHA-256 verifies, and decodes raw unnormalized surfaces for a
 * manifest v2 prepared bare body (`IMountBodyFiles`), using the bounded cache. */
export function loadBodySurfaces(
  body: IMountBodyFiles,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<readonly IMiniatureSurface[] | undefined> {
  return loadModel.loadBodySurfaces(body, level, signal);
}

/** The same for one weapon model of a body with connection points. */
export function loadWeapon(
  shape: IWeaponShape,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<readonly IMiniatureSurface[] | undefined> {
  return loadModel.loadWeapon(shape, level, signal);
}

/** The same for a gallery body, with the connection points of its file. */
export function loadBody(
  body: IMountBodyFiles,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<ReturnType<typeof decodeBody> | undefined> {
  return loadModel.loadBody(body, level, signal);
}
