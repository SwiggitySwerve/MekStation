/**
 * Read pack assets from a folder or over HTTP(S). Remote reads follow
 * redirects and make three tries with a growing wait; each try has a time
 * limit (default 180 seconds) and a timeout counts as a failed try.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  errorMessage,
  PackCheckError,
  type IPackLocation,
  type IPackSource,
} from './types';

export function folderSource(folder: string): IPackSource {
  return {
    label: folder,
    read: async (name) => {
      try {
        return await readFile(join(folder, name));
      } catch (error) {
        throw new PackCheckError(
          `Could not read ${name} from ${folder}: ${errorMessage(error)}`,
        );
      }
    },
  };
}

/** The part of a fetch response the download uses; the built-in `Response` fits. */
export interface IHttpResponse {
  readonly headers?: Headers;
  readonly body?: ReadableStream<Uint8Array> | null;
  readonly ok: boolean;
  readonly status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init: RequestInit,
) => Promise<IHttpResponse>;

export interface IHttpOptions {
  readonly fetchImpl?: FetchLike;
  readonly signal?: AbortSignal;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly tries?: number;
  readonly firstWaitMs?: number;
  /** Time limit per index or notice request, or per stall for streamed bundles. */
  readonly timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_SECONDS = 180;

/** Rejects when `signal` aborts; never rejects unobserved. */
function abortion(signal: AbortSignal, ms: number): Promise<never> {
  const limit = new Promise<never>((_, reject) => {
    signal.addEventListener(
      'abort',
      () => reject(new Error(`timed out after ${ms} ms`)),
      { once: true },
    );
  });
  limit.catch(() => undefined);
  return limit;
}

const wait = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms);
  });

/** Statuses worth another try; any other failure status is final. */
export const retryable = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

export class PackUnavailableError extends PackCheckError {}
export class NetworkError extends PackCheckError {}
export class FinalHttpError extends PackCheckError {}

export function httpSource(
  baseUrl: string,
  options: IHttpOptions = {},
): IPackSource {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? wait;
  const tries = options.tries ?? 3;
  const firstWaitMs = options.firstWaitMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_SECONDS * 1000;
  const base = baseUrl.replace(/\/+$/, '');
  return {
    label: base,
    read: async (name) => {
      const url = `${base}/${encodeURIComponent(name)}`;
      let last = '';
      for (let attempt = 1; attempt <= tries; attempt++) {
        options.signal?.throwIfAborted();
        if (attempt > 1) await sleep(firstWaitMs * (attempt - 1));
        try {
          options.signal?.throwIfAborted();
          const timeout = AbortSignal.timeout(timeoutMs);
          const signal = options.signal
            ? AbortSignal.any([timeout, options.signal])
            : timeout;
          const limit = abortion(signal, timeoutMs);
          const response = await Promise.race([
            fetchImpl(url, { redirect: 'follow', signal }),
            limit,
          ]);
          if (response.ok)
            return Buffer.from(
              await Promise.race([response.arrayBuffer(), limit]),
            );
          if (response.status === 404)
            throw new PackUnavailableError(
              'This model pack is not available. HTTP 404 for ' + name,
            );
          last = `HTTP ${response.status}`;
          if (!retryable(response.status))
            throw new FinalHttpError(
              `Could not download ${name} from ${url}: ${last}`,
            );
        } catch (error) {
          options.signal?.throwIfAborted();
          if (
            error instanceof FinalHttpError ||
            error instanceof PackUnavailableError
          )
            throw error;
          last = errorMessage(error);
        }
      }
      throw new NetworkError(
        `Could not download ${name} from ${url} after ${tries} tries: ${last}`,
      );
    },
  };
}

export const sourceFor = (
  location: IPackLocation,
  http: IHttpOptions = {},
): IPackSource =>
  location.kind === 'folder'
    ? folderSource(location.location)
    : httpSource(location.location, http);
