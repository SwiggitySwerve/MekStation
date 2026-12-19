/**
 * Shared on-demand loads for the boards and workshop. An individual
 * subscription may be cancelled without invalidating another visible copy.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { sha256 } from 'js-sha256';

import type { MiniatureLevel } from './format';
import type { IMiniatureAsset } from './pack';

import { decodeMiniature } from './decode';
import { assetIdentity, assetUrl } from './pack';

type Model = ReturnType<typeof decodeMiniature>;
type FetchAsset = (
  path: string,
  init: { signal: AbortSignal; mode: 'same-origin'; redirect: 'error' },
) => Promise<Pick<Response, 'ok' | 'arrayBuffer'>>;
interface ILoad {
  readonly controller: AbortController;
  readonly pending: Promise<Model>;
  readers: number;
}

async function readModel(
  get: FetchAsset,
  asset: IMiniatureAsset,
  level: MiniatureLevel,
  signal: AbortSignal,
) {
  const response = await get(assetUrl(asset, level), {
    mode: 'same-origin',
    redirect: 'error',
    signal,
  });
  if (!response.ok) throw Error('Unavailable miniature ' + asset.id);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const expected = asset[level];
  if (
    bytes.byteLength !== expected.bytes ||
    sha256(new Uint8Array(bytes)) !== expected.sha256
  ) {
    throw Error('Miniature integrity mismatch for ' + asset.id);
  }
  return decodeMiniature(bytes, assetIdentity(asset, level));
}

export function createModelLoader(get: FetchAsset) {
  const jobs = new Map<string, ILoad>();
  const recent = {
    board: new Map<string, Model>(),
    studio: new Map<string, Model>(),
  };
  return function load(
    asset: IMiniatureAsset,
    level: MiniatureLevel,
    signal?: AbortSignal,
  ): Promise<Model | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined);
    const key = assetUrl(asset, level);
    const cache = recent[level];
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return Promise.resolve(hit);
    }
    let job = jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const pending = readModel(get, asset, level, controller.signal)
        .then((model) => {
          if (controller.signal.aborted) throw controller.signal.reason;
          cache.set(key, model);
          // Keep common battle pieces. Only the active workshop needs fine meshes.
          const limit = level === 'board' ? 24 : 3;
          if (cache.size > limit) cache.delete(cache.keys().next().value!);
          return model;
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
        (model) => {
          done();
          resolve(model);
        },
        (error) => {
          done();
          reject(error);
        },
      );
    });
  };
}
export const loadModel = createModelLoader((url, init) => fetch(url, init));
