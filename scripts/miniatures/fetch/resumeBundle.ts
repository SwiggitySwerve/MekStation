/** GitHub can ignore If-Range. Only the pinned digest identifies a partial,
 * and only a matching Content-Range can extend it. */
import { lstat, mkdir, open, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { IFetchOptions } from './run';
import type { IIndexBundle } from './types';

import { checkBundleDigest } from './bundle';
import { removeWithRetry } from './disk';
import {
  type IHttpOptions,
  NetworkError,
  FinalHttpError,
  retryable,
  PackUnavailableError,
} from './source';
import { errorMessage, PackCheckError } from './types';

export class BundleIntegrityError extends PackCheckError {}

const partialPath = (dir: string, entry: IIndexBundle) =>
  join(dir, entry.sha256 + '.part');

async function partialSize(path: string): Promise<number> {
  try {
    const file = await lstat(path);
    if (!file.isFile()) throw new PackCheckError('Invalid partial file');
    return file.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
}

interface ITransferOptions extends IHttpOptions {
  readonly progress?: (entry: IIndexBundle, received: number) => void;
}

/** Restart the stall clock on each chunk. A long download is not a stall. */
async function receive(
  path: string,
  url: string,
  entry: IIndexBundle,
  offset: number,
  options: ITransferOptions,
) {
  const controller = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  let timer: NodeJS.Timeout;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 45000);
  };
  arm();
  try {
    const headers = offset ? { Range: 'bytes=' + offset + '-' } : undefined;
    const response = await (options.fetchImpl ?? fetch)(url, {
      signal,
      headers,
      redirect: 'follow',
    });
    const range = response.headers?.get('content-range');
    const length = response.headers?.get('content-length');
    // A chunked mirror may ignore Range. Keep the old partial until its
    // replacement passes the pinned length and digest checks.
    let replacement: Buffer | undefined;
    if (
      response.status === 206 &&
      offset &&
      range === 'bytes ' + offset + '-' + (entry.bytes - 1) + '/' + entry.bytes
    ) {
      // Continue at the checked offset.
    } else if (
      response.status === 200 &&
      (length === String(entry.bytes) || length == null)
    ) {
      if (offset && length == null) replacement = Buffer.alloc(entry.bytes);
      else await removeWithRetry(path);
      offset = 0;
    } else {
      await response.body?.cancel();
      if (response.status === 404)
        throw new PackUnavailableError('This model pack is not available.');
      if (response.status === 206 || response.status === 416)
        await removeWithRetry(path);
      else if (!response.ok && !retryable(response.status))
        throw new FinalHttpError(
          'Could not download ' + entry.name + ': HTTP ' + response.status,
        );
      throw new Error('Unexpected bundle response: HTTP ' + response.status);
    }
    const file = replacement
      ? undefined
      : await open(path, offset ? 'a' : 'wx');
    try {
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Empty download');
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value.length) continue;
        arm();
        offset += value.byteLength;
        if (offset > entry.bytes)
          throw new Error('Bundle exceeds its pinned length');
        if (file) await file.writeFile(value);
        else replacement!.set(value, offset - value.byteLength);
        options.progress?.(entry, offset);
      }
      await file?.sync();
    } finally {
      await file?.close();
    }
    if (offset !== entry.bytes) throw new Error('Incomplete bundle');
    return replacement;
  } finally {
    clearTimeout(timer!);
    controller.abort();
  }
}

export async function resumeBundle(
  dir: string,
  base: string,
  entry: IIndexBundle,
  options: ITransferOptions,
): Promise<Buffer> {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory())
    throw new PackCheckError('Invalid download folder');
  const path = partialPath(dir, entry);
  const url = base.replace(/\/+$/, '') + '/' + encodeURIComponent(entry.name);
  let best = 0;
  let stalled = 0;
  let corrupt = false;
  let restarted = false;
  for (;;) {
    options.signal?.throwIfAborted();
    let offset = await partialSize(path);
    if (offset > entry.bytes) {
      await removeWithRetry(path);
      offset = 0;
    }
    best = Math.max(best, offset);
    options.progress?.(entry, offset);
    try {
      const replacement =
        offset !== entry.bytes
          ? await receive(path, url, entry, offset, options)
          : undefined;
      const data = replacement ?? (await readFile(path));
      try {
        checkBundleDigest(entry, data);
        return data;
      } catch (error) {
        if (!replacement) await removeWithRetry(path);
        best = 0;
        if (corrupt) throw new BundleIntegrityError(errorMessage(error));
        corrupt = true;
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      if (
        error instanceof PackCheckError ||
        ['ENOSPC', 'EROFS', 'EDQUOT', 'EACCES', 'EPERM', 'EBUSY'].includes(
          (error as NodeJS.ErrnoException).code ?? '',
        )
      )
        throw error;
      const written = await partialSize(path);
      if (written > best) {
        best = written;
        stalled = 0;
      } else if (offset && !written && !restarted) {
        restarted = true;
        best = 0;
      } else if (++stalled >= (options.tries ?? 3))
        throw new NetworkError(
          'Could not download ' + entry.name + ': ' + errorMessage(error),
        );
    }
    const ms = (options.firstWaitMs ?? 1000) * 2 ** Math.max(0, stalled - 1);
    if (options.sleep) await options.sleep(ms);
    else await delay(ms, undefined, { signal: options.signal });
  }
}

export async function prunePartials(
  dir: string,
  needed: readonly IIndexBundle[],
) {
  try {
    if (!(await lstat(dir)).isDirectory())
      throw new PackCheckError('Invalid download folder');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const keep = new Set(needed.map((entry) => partialPath(dir, entry)));
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    if (/^[a-f0-9]{64}\.part$/.test(name) && !keep.has(path))
      await removeWithRetry(path);
  }
}

export function bundleTransfers(
  folder: string,
  baseUrl: string,
  options: ITransferOptions,
): Pick<IFetchOptions, 'readBundle' | 'releaseBundle' | 'prunePartials'> {
  return {
    prunePartials: (needed) => prunePartials(folder, needed),
    readBundle: (entry: IIndexBundle) =>
      resumeBundle(folder, baseUrl, entry, options),
    releaseBundle: (entry: IIndexBundle) =>
      removeWithRetry(partialPath(folder, entry)),
  };
}
