/** The desktop main process uses the CLI's plan, verification and atomic writes. */
import { lstat, readFile, readdir, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  IMiniatureDownload,
  IMiniatureStatus,
  MiniatureNotice,
} from '../../desktop/types/Miniatures';
import type { IHttpOptions } from './fetch/source';
import type { IPackPin } from './fetch/types';

import pack from '../../config/miniature-packs.json';
import { diskFree } from '../../desktop/services/local/diskFree';
import { memberProblem, safeTarget } from './fetch/bundle';
import { findTemporaryFiles, removeFiles } from './fetch/cleanup';
import {
  checkIndexDigest,
  isPublished,
  parseIndex,
  parsePin,
} from './fetch/contract';
import {
  readManifests,
  writeAtomic,
  removeWithRetry,
  isTemporaryName,
} from './fetch/disk';
import { inventory } from './fetch/inventory';
import { expectedBundles, PACK_FOLDERS } from './fetch/manifests';
import {
  bundleTransfers,
  BundleIntegrityError,
  prunePartials,
} from './fetch/resumeBundle';
import { runFetch } from './fetch/run';
import { httpSource, NetworkError, PackUnavailableError } from './fetch/source';
import { BundleKind, errorMessage } from './fetch/types';

const pinned = parsePin(pack);
const indexName = 'miniature-index.json';

function noticePath(path: string, which: MiniatureNotice): string {
  return join(path, which === 'credits' ? 'CREDITS.md' : 'LICENSE.md');
}

/** Keep the pinned index and original notices available even on an offline first start. */
export async function prepareIndex(
  directory: string,
  pin: IPackPin = pinned,
  http?: IHttpOptions,
): Promise<void> {
  if (!isPublished(pin)) throw new Error('Miniature index is not pinned');
  const source = httpSource(pin.baseUrl, http);
  const index = await source.read('index.json');
  checkIndexDigest(index, pin);
  const credits = await source.read('CREDITS.md');
  const repository =
    'https://raw.githubusercontent.com/' +
    pin.repository +
    '/refs/tags/' +
    pin.tag;
  const license = await httpSource(repository, http).read('LICENSE.md');
  if (
    !credits.toString().includes('`' + pin.tag + '`') ||
    !license.toString().trim()
  )
    throw new Error('Mismatched miniature notices');
  const notices = join(directory, 'miniature-notices');
  await writeAtomic(noticePath(notices, 'credits'), credits);
  await writeAtomic(noticePath(notices, 'license'), license);
  await writeAtomic(join(directory, indexName), index);
}

export async function openDownload(
  directory: string,
  dest: string,
): Promise<IMiniatureDownload> {
  const notices = join(directory, 'miniature-notices');
  return createDownload({
    manifestRoot: join(directory, 'public'),
    dest,
    pin: pinned,
    index: await readFile(join(directory, indexName)),
    notices: {
      credits: await readFile(noticePath(notices, 'credits'), 'utf8'),
      license: await readFile(noticePath(notices, 'license'), 'utf8'),
    },
  });
}

async function checkFolders(dest: string) {
  for (const path of [
    dest,
    join(dest, 'downloads'),
    ...PACK_FOLDERS.map((folder) => join(dest, folder)),
  ]) {
    try {
      if (!(await lstat(path)).isDirectory())
        throw new Error('Invalid miniature folder');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

interface IOptions {
  readonly manifestRoot: string;
  readonly dest: string;
  readonly pin: IPackPin;
  readonly index: Buffer;
  readonly notices: Readonly<Record<MiniatureNotice, string>>;
  readonly http?: IHttpOptions;
  readonly freeBytes?: (folder: string) => Promise<number>;
}

export function downloadProblem(error: unknown): string {
  if (error instanceof PackUnavailableError)
    return 'This model pack is not available.';
  const message = errorMessage(error);
  if (/ENOSPC|EDQUOT/.test(message))
    return 'The disk is full. Free some space, then resume the download.';
  if (/Could not download/.test(message))
    return 'The download failed. Check your internet connection and try again.';
  if (/EACCES|EPERM|EROFS|EBUSY/.test(message))
    return 'Check write permissions for the miniature-pack folder in MekStation’s data folder, then retry.';
  return 'MekStation could not verify the miniature files. Try the download again.';
}

export async function createDownload({
  manifestRoot,
  dest,
  pin,
  index,
  notices: originals,
  http,
  freeBytes = diskFree,
}: IOptions): Promise<IMiniatureDownload> {
  await checkFolders(dest);
  const files = expectedBundles(await readManifests(manifestRoot)).flatMap(
    (bundle) => bundle.files,
  );
  const installedBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const cache = await inventory(dest);
  const partials = join(dest, 'downloads');
  const options = {
    manifestRoot,
    dest,
    pin,
    request: { bodies: null, thumbnails: false },
    force: false,
    present: (items: Parameters<typeof cache.check>[0]) => cache.check(items),
    prune: false,
    log: () => {},
    dryRun: true,
  };
  const local = { label: 'packaged index', read: async () => index };
  const empty = await runFetch({ ...options, force: true, source: local });
  if (!empty.ok) throw new Error(empty.failures.join(' '));
  const total = empty.bytes;
  const bundles = parseIndex(JSON.parse(index.toString())).bundles;
  await prunePartials(partials, bundles);
  const repair = join(dest, 'repair');
  // The local index and manifests have been checked. Clean old pack data even
  // when paused or ready, before reserving space for new downloads.
  await removeFiles(dest, [
    ...(await findTemporaryFiles(dest)),
    ...empty.unnamed.filter((name) => !name.endsWith('/')),
  ]);
  for (const folder of [partials, dest]) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      (error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      },
    );
    for (const item of entries)
      if (item.isFile() && isTemporaryName(item.name))
        await removeWithRetry(join(folder, item.name));
  }
  const marked = await lstat(repair).then(
    () => true,
    () => false,
  );
  if (marked) cache.reset();
  const absent: IMiniatureStatus = {
    phase: 'absent',
    remaining: total,
    total,
    installedBytes,
    notices: false,
    // electron-builder sets this variable only for the portable executable.
    uninstallRemovesModels:
      process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_DIR,
  };
  let state = absent;
  async function installedNotice(which: MiniatureNotice) {
    const path = noticePath(dest, which);
    return (
      (await lstat(path)).isFile() &&
      (await readFile(path, 'utf8')) === originals[which]
    );
  }
  const present = await runFetch({ ...options, source: local });
  if (present.ok) {
    await cache.save();
    if (!present.bytes) await prunePartials(partials, []);
    if (marked) await removeWithRetry(repair);
  }
  const notices = await Promise.all([
    installedNotice('credits'),
    installedNotice('license'),
  ]).then(
    (values) => values.every(Boolean),
    () => false,
  );
  state = {
    ...absent,
    notices,
    remaining: present.bytes,
    phase:
      !present.bytes && notices
        ? 'ready'
        : present.filesPresent || notices
          ? 'paused'
          : 'absent',
  };
  // A locked or damaged file must not take Retry and Remove down with it.
  if (!present.ok)
    state = {
      ...absent,
      notices,
      phase: 'failed',
      error: downloadProblem(new Error(present.failures.join(' '))),
    };
  return {
    status: () => state,
    notice: async (which) => originals[which],
    async remove() {
      state = { ...state, phase: 'removing' };
      try {
        await checkFolders(dest);
        await removeWithRetry(dest, true);
        cache.reset();
        state = absent;
      } catch {
        state = {
          ...state,
          phase: 'failed',
          removalFailed: true,
          error:
            'Could not remove the miniatures. Check that the folder is writable.',
        };
      }
    },
    async start(signal, onBundle, verify = false, checkOnly = false) {
      const previous = state;
      state = {
        ...state,
        removalFailed: false,
        phase: 'checking',
        error: undefined,
        retryable: false,
      };
      try {
        await checkFolders(dest);
        const plan = await runFetch({
          ...options,
          source: local,
          present: (items) => cache.check(items, verify, signal),
        });
        if (!plan.ok) throw new Error(plan.failures.join(' '));
        await cache.save();
        signal.throwIfAborted();
        state = {
          ...state,
          remaining: plan.bytes,
          ...(verify
            ? { checked: plan.filesPresent, files: files.length }
            : { checked: undefined, files: undefined }),
        };
        if (verify) await removeWithRetry(repair);
        if (checkOnly) {
          state = { ...state, phase: 'paused' };
          return;
        }
        if (!plan.bytes && state.notices) {
          state = { ...state, phase: 'ready' };
          return;
        }
        await mkdir(dest, { recursive: true });
        if (
          (await freeBytes(dest)) <
          plan.missingBytes + 2 * plan.largestBundle
        )
          throw new Error('ENOSPC');
        state = { ...state, phase: 'downloading' };
        if (!state.notices) {
          await writeAtomic(
            noticePath(dest, 'license'),
            Buffer.from(originals.license),
          );
          await writeAtomic(
            noticePath(dest, 'credits'),
            Buffer.from(originals.credits),
          );
          state = { ...state, notices: true };
        }
        const received = new Map<string, number>();
        let problem: unknown;
        const result = await runFetch({
          ...options,
          dryRun: false,
          parallel: 2,
          previewsFirst: true,
          ...bundleTransfers(partials, pin.baseUrl, {
            ...http,
            signal,
            progress(entry, bytes) {
              const previous = received.get(entry.sha256) ?? 0;
              received.set(entry.sha256, bytes);
              state = {
                ...state,
                remaining: Math.max(0, state.remaining + previous - bytes),
              };
            },
          }),
          stopOnError(error) {
            if (!problem || error instanceof BundleIntegrityError)
              problem = error;
            return (
              error instanceof NetworkError ||
              error instanceof PackUnavailableError ||
              /ENOSPC|EDQUOT/.test(errorMessage(error))
            );
          },
          signal,
          source: local,
          onBundle: (_bytes, kind) =>
            onBundle?.(kind === BundleKind.Thumbnails),
        });
        if (!result.ok) throw problem ?? new Error(result.failures.join(' '));
        const final = await runFetch({ ...options, source: local });
        if (!final.ok || final.bytes) throw new Error('Unverified files');
        await cache.save();
        state = { ...state, phase: 'ready', remaining: 0 };
      } catch (error) {
        state = signal.aborted
          ? verify && state.phase === 'checking'
            ? previous
            : { ...state, phase: 'paused' }
          : error instanceof NetworkError
            ? {
                ...state,
                phase: 'offline',
                error:
                  'Waiting for a connection. MekStation will retry automatically.',
              }
            : {
                ...state,
                phase: 'failed',
                error: downloadProblem(error),
                retryable: /EPERM|EACCES|EBUSY/.test(errorMessage(error)),
              };
      }
    },
  };
}

/** The embedded server may read only the current manifests' verified members. */
export async function modelReader(manifestRoot: string, dest: string) {
  const members = expectedBundles(await readManifests(manifestRoot)).flatMap(
    (bundle) => bundle.files,
  );
  const known = new Map(members.map((file) => ['/' + file.path, file]));
  return async (pathname: string) => {
    const file = known.get(pathname);
    if (!file) return null;
    try {
      await checkFolders(dest);
      const path = safeTarget(dest, file.path);
      const info = await lstat(path);
      if (!info.isFile()) return null;
      if (info.size === file.bytes) {
        const data = await readFile(path);
        if (!memberProblem(file, data)) return data;
      }
      await writeAtomic(join(dest, 'repair'), Buffer.from('check'));
      return null;
    } catch {
      return null;
    }
  };
}
