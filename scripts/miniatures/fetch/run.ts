/**
 * Orchestrates `npm run miniatures:fetch`: remove leftover temporary files,
 * read and check the index, skip bundles whose files are already right,
 * download, check, decode and write the rest (thumbnails first, at most four
 * bundles at once), then
 * report (and with `--prune` delete) files no manifest names.
 */
import { openBundle, safeTarget } from './bundle';
import {
  findTemporaryFiles,
  findUnnamed,
  removeFiles,
  unnamedReport,
} from './cleanup';
import { checkIndexDigest, parseIndex } from './contract';
import { checkPresent, readManifests, writeAtomic } from './disk';
import { namedPaths } from './manifests';
import { checkIndex, planFetch } from './plan';
import { inPool } from './pool';
import {
  BundleKind,
  errorMessage,
  PackCheckError,
  type IExpectedBundle,
  type IFetchRequest,
  type IIndexBundle,
  type IPackManifests,
  type IPackPin,
  type IPackSource,
} from './types';

export const MAX_PARALLEL_BUNDLES = 4;

export interface IFetchOptions {
  /** Folder holding `miniatures/manifest.json` and `miniature-mounts/manifest.json`. */
  readonly manifestRoot: string;
  /** Folder that receives `miniatures/` and `miniature-mounts/`. */
  readonly dest: string;
  readonly source: IPackSource;
  readonly pin: IPackPin;
  readonly request: IFetchRequest;
  readonly dryRun: boolean;
  readonly force: boolean;
  /** Delete files in the pack folders that neither manifest names. */
  readonly prune: boolean;
  readonly log: (line: string) => void;
  /** Interactive downloads can stop after the current writes finish. */
  readonly signal?: AbortSignal;
  readonly onBundle?: (bytes: number, kind: BundleKind) => void;
  readonly readBundle?: (entry: IIndexBundle) => Promise<Buffer>;
  readonly releaseBundle?: (entry: IIndexBundle) => Promise<void>;
  readonly present?: typeof checkPresent;
  readonly parallel?: number;
  readonly previewsFirst?: boolean;
  readonly prunePartials?: (needed: readonly IIndexBundle[]) => Promise<void>;
  /** Only a systemic failure (lost network or full disk) stops other jobs. */
  readonly stopOnError?: (error: unknown) => boolean;
}

export interface IFetchSummary {
  readonly bundlesFetched: number;
  readonly filesWritten: number;
  readonly filesPresent: number;
  readonly missingBytes: number;
  readonly largestBundle: number;
  /** Bundle bytes downloaded (or, in a dry run, that would be). */
  readonly bytes: number;
  /** Leftover temporary files removed at the start. */
  readonly temporaryRemoved: number;
  /** Entries in the pack folders that neither manifest names, as `folder/name`. */
  readonly unnamed: readonly string[];
  readonly pruned: number;
  readonly failures: readonly string[];
  readonly ok: boolean;
}

interface IBundleJob {
  readonly bundle: IExpectedBundle;
  readonly entry: IIndexBundle;
  readonly targets: readonly string[];
  /** Per member: already on disk with the right size and hash. */
  readonly present: readonly boolean[];
}

async function readIndex(options: IFetchOptions) {
  const indexBytes = await options.source.read('index.json');
  checkIndexDigest(indexBytes, options.pin);
  let json: unknown;
  try {
    json = JSON.parse(indexBytes.toString('utf8'));
  } catch (error) {
    throw new PackCheckError(`index.json is not JSON: ${errorMessage(error)}`);
  }
  const index = parseIndex(json);
  if (index.tag !== options.pin.tag)
    throw new PackCheckError(
      `index.json is for ${index.tag}; config/miniature-packs.json pins ${options.pin.tag}`,
    );
  return index;
}

async function loadJobs(
  options: IFetchOptions,
  manifests: IPackManifests,
): Promise<IBundleJob[]> {
  const plan = planFetch(manifests, options.request);
  const entries = checkIndex(await readIndex(options), manifests, plan);
  const items = plan.bundles.flatMap((bundle) =>
    bundle.files.map((file) => ({
      path: safeTarget(options.dest, file.path),
      digest: file,
    })),
  );
  const flags = options.force
    ? items.map(() => false)
    : await (options.present ?? checkPresent)(items);
  let at = 0;
  return plan.bundles.map((bundle) => {
    const count = bundle.files.length;
    const job = {
      bundle,
      entry: entries.get(bundle.name)!,
      targets: items.slice(at, at + count).map((item) => item.path),
      present: flags.slice(at, at + count),
    };
    at += count;
    return job;
  });
}

async function download(
  options: IFetchOptions,
  needed: readonly IBundleJob[],
  failures: string[],
) {
  let stopped = false;
  const tally = { bundles: 0, files: 0, bytes: 0 };
  // Thumbnails start first: pickers can show every body before its models land.
  const previews = needed.filter(
    (j) => j.bundle.kind === BundleKind.Thumbnails,
  );
  const models = needed.filter((j) => j.bundle.kind !== BundleKind.Thumbnails);
  const batches = options.previewsFirst
    ? [previews, models]
    : [[...previews, ...models]];
  for (const batch of batches) {
    await inPool(
      batch,
      options.parallel ?? MAX_PARALLEL_BUNDLES,
      async (job) => {
        if (options.signal?.aborted || stopped) return;
        try {
          const data = options.readBundle
            ? await options.readBundle(job.entry)
            : await options.source.read(job.bundle.name);
          tally.bytes += data.length;
          const files = await openBundle(job.bundle, job.entry, data);
          let wrote = 0;
          for (let i = 0; i < files.length; i++) {
            if (job.present[i]) continue;
            await writeAtomic(job.targets[i], files[i].data);
            wrote += 1;
          }
          await options.releaseBundle?.(job.entry);
          tally.bundles += 1;
          tally.files += wrote;
          options.onBundle?.(data.length, job.bundle.kind);
          options.log(
            `fetched ${job.bundle.name}: ${wrote} files, ${data.length} bytes`,
          );
        } catch (error) {
          failures.push(errorMessage(error));
          if (options.stopOnError?.(error)) stopped = true;
        }
      },
    );
  }
  return tally;
}

/** Report, and with `--prune` outside a dry run delete, files no manifest names. */
async function tidy(options: IFetchOptions, manifests: IPackManifests) {
  const unnamed = await findUnnamed(options.dest, namedPaths(manifests));
  if (!unnamed.length) return { unnamed, pruned: 0 };
  const deleting = options.prune && !options.dryRun;
  const pruned = deleting ? await removeFiles(options.dest, unnamed) : 0;
  options.log(
    unnamedReport(
      unnamed,
      deleting
        ? `Deleted ${pruned} (folders are left alone).`
        : options.dryRun
          ? 'A dry run deletes nothing.'
          : 'Run with --prune to delete them.',
    ),
  );
  return { unnamed, pruned };
}

function summaryLine(s: IFetchSummary, dryRun: boolean): string {
  const failed = s.failures.length ? `; ${s.failures.length} failed` : '';
  if (dryRun)
    return (
      `miniatures:fetch (dry run): would fetch ${s.bundlesFetched} bundles, ` +
      `${s.filesWritten} files, ${s.filesPresent} files already present, ${s.bytes} bytes${failed}`
    );
  return (
    `miniatures:fetch: ${s.bundlesFetched} bundles fetched, ${s.filesWritten} files written, ` +
    `${s.filesPresent} files already present, ${s.bytes} bytes downloaded${failed}`
  );
}

export async function runFetch(options: IFetchOptions): Promise<IFetchSummary> {
  const failures: string[] = [];
  let summary: IFetchSummary = {
    bundlesFetched: 0,
    filesWritten: 0,
    filesPresent: 0,
    missingBytes: 0,
    largestBundle: 0,
    bytes: 0,
    temporaryRemoved: 0,
    unnamed: [],
    pruned: 0,
    failures,
    ok: false,
  };
  let manifests: IPackManifests | null = null;
  try {
    const leftovers = await findTemporaryFiles(options.dest);
    if (leftovers.length && options.dryRun)
      options.log(`would remove ${leftovers.length} leftover temporary files`);
    if (leftovers.length && !options.dryRun) {
      const removed = await removeFiles(options.dest, leftovers);
      summary = { ...summary, temporaryRemoved: removed };
      options.log(`removed ${removed} leftover temporary files`);
    }
    manifests = await readManifests(options.manifestRoot);
    const jobs = await loadJobs(options, manifests);
    const requested = jobs.reduce((n, j) => n + j.bundle.files.length, 0);
    const filesPresent = jobs.reduce(
      (n, j) => n + j.present.filter(Boolean).length,
      0,
    );
    const needed = jobs.filter((j) => j.present.some((p) => !p));
    // A selective fetch knows nothing about partial downloads for other bodies.
    if (
      !options.dryRun &&
      options.request.bodies === null &&
      !options.request.thumbnails
    )
      await options.prunePartials?.(needed.map((job) => job.entry));
    if (options.dryRun) {
      for (const job of needed)
        options.log(
          `would fetch ${job.bundle.name} (${job.entry.bytes} bytes)`,
        );
      summary = {
        ...summary,
        bundlesFetched: needed.length,
        missingBytes: needed.reduce(
          (sum, job) =>
            sum +
            job.bundle.files.reduce(
              (n, file, i) => n + (job.present[i] ? 0 : file.bytes),
              0,
            ),
          0,
        ),
        largestBundle: needed.reduce(
          (n, job) => Math.max(n, job.entry.bytes),
          0,
        ),
        filesWritten: requested - filesPresent,
        filesPresent,
        bytes: needed.reduce((n, j) => n + j.entry.bytes, 0),
        ok: true,
      };
    } else {
      const tally = await download(options, needed, failures);
      summary = {
        ...summary,
        bundlesFetched: tally.bundles,
        filesWritten: tally.files,
        filesPresent,
        bytes: tally.bytes,
        ok: failures.length === 0 && filesPresent + tally.files === requested,
      };
    }
  } catch (error) {
    failures.push(errorMessage(error));
    summary = { ...summary, ok: false };
  }
  if (manifests) {
    try {
      summary = { ...summary, ...(await tidy(options, manifests)) };
    } catch (error) {
      failures.push(`Could not tidy the pack folders: ${errorMessage(error)}`);
      summary = { ...summary, ok: false };
    }
  }
  for (const failure of failures) options.log(`FAILED ${failure}`);
  options.log(summaryLine(summary, options.dryRun));
  return summary;
}
