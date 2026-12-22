/**
 * Measure independent chassis on a bounded queue. Only the caller writes
 * evidence, and the job index keeps report order independent of timing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { parentPort, Worker, workerData } from 'node:worker_threads';

import type { IGalleryJob, readGalleryJobs } from './inputs';

import { canFitMantisLance } from './mantisLance';
import { prepareBody } from './prepare';
import { canTransferRetractedRail } from './retractedTransfer';
import { canFitStockAdjustment } from './stockAdjustment';
import { canFitArmLaunchers } from './variantArmLaunchers';
import { canFitBackRack } from './variantBackRack';
import { canFitForearmPods } from './variantForearmPods';
import { canFitPodLasers } from './variantPodLasers';
import { canFitVariantShield } from './variantShield';
import { canFitSleeveLasers } from './variantSleeveLasers';
import { canFitSpikes } from './variantSpikes';
import { canFitVariantSword } from './variantSword';
import { canFitWristPpc } from './variantWristPpc';

type Inventory = ReturnType<typeof readGalleryJobs>;
type Context = Omit<Inventory, 'jobs'> & { readonly views: boolean };
/** `module` tells this file that it was loaded as a gallery worker. */
type WorkerContext = Context & { readonly module: string };
type Measurement = Awaited<ReturnType<typeof prepareBody>>;
type Result = Measurement | { readonly error: string };

/** A worker can omit an expected attachment or invent one on a different
 * chassis. In either case replay the complete job once with its real inputs.
 * Test for the field itself so invalid values cannot bypass comparison. */
const variantFits = [
  { key: 'armLaunchers', label: 'arm launcher', eligible: canFitArmLaunchers },
  { key: 'backRack', label: 'back rack', eligible: canFitBackRack },
  { key: 'forearmPods', label: 'forearm pod', eligible: canFitForearmPods },
  { key: 'lance', label: 'lance', eligible: canFitMantisLance },
  { key: 'podLasers', label: 'pod laser', eligible: canFitPodLasers },
  { key: 'rail', label: 'rail', eligible: canTransferRetractedRail },
  { key: 'shieldFit', label: 'shield', eligible: canFitVariantShield },
  { key: 'sleeveLasers', label: 'sleeve laser', eligible: canFitSleeveLasers },
  { key: 'spikes', label: 'spikes', eligible: canFitSpikes },
  {
    key: 'stockAdjustment',
    label: 'stock adjustment',
    eligible: canFitStockAdjustment,
  },
  { key: 'sword', label: 'sword', eligible: canFitVariantSword },
  { key: 'wristPpc', label: 'wrist PPC', eligible: canFitWristPpc },
] as const satisfies readonly {
  key: keyof Measurement['record']['variants'][number];
  label: string;
  eligible: (body: IGalleryJob['body']) => boolean;
}[];

function variantToReplay({ body }: IGalleryJob, result: Result) {
  if ('error' in result) return;
  return variantFits.find(
    ({ key, eligible }) =>
      eligible(body) ||
      result.record.variants?.some((v) => Object.hasOwn(v, key)),
  );
}

/** A worker may deliver its plain records in the host's realm when the
 * caller runs in a VM. Rebuild only those records before strict source
 * comparisons. Retain undefined fields, signed zero and binary sheets. */
function localEvidence(value: unknown): unknown {
  if (!value || typeof value !== 'object' || ArrayBuffer.isView(value))
    return value;
  if (Array.isArray(value)) return Array.from(value, localEvidence);
  if (Object.prototype.toString.call(value) !== '[object Object]') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, localEvidence(v)]),
  );
}

async function measure(
  job: IGalleryJob,
  { recipes, directory, views }: Context,
): Promise<Result> {
  try {
    return await prepareBody(job, recipes, directory, views);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const assigned = workerData as WorkerContext | null | undefined;
if (parentPort && assigned?.module === __filename) {
  const port = parentPort;
  port.on('message', async (job: IGalleryJob) => {
    port.postMessage(await measure(job, assigned));
  });
}

/** Node 22 ignores tsx's import hooks inside a worker and then cannot resolve
 * this file's imports. Its require hook works on every supported version. */
function startWorker(context: Context): Worker {
  const load = [require.resolve('tsx/cjs'), __filename]
    .map((path) => `require(${JSON.stringify(path)});`)
    .join('');
  const data: WorkerContext = { ...context, module: __filename };
  return new Worker(load, { eval: true, workerData: data });
}

export async function measureGallery(
  { jobs, recipes, directory }: Inventory,
  { views, workers }: { readonly views: boolean; readonly workers: number },
  receive: (index: number, result: Result) => void,
): Promise<void> {
  const context = { recipes, directory, views };
  const count = Math.min(workers, jobs.length);
  if (count <= 1) {
    for (const [index, job] of jobs.entries())
      receive(index, await measure(job, context));
    return;
  }
  const pool: Worker[] = [];
  let failed = false;
  try {
    await new Promise<void>((resolve, reject) => {
      let next = 0;
      let remaining = jobs.length;
      // A sibling's reply can already be queued when a write or dispatch fails.
      function fail(error: unknown) {
        if (failed || !remaining) return;
        failed = true;
        reject(error);
      }
      function start() {
        const worker = startWorker(context);
        pool.push(worker);
        let index: number | undefined;
        function dispatch() {
          if (failed || next === jobs.length) return;
          index = next++;
          worker.postMessage(jobs[index]);
        }
        worker.on('error', fail);
        worker.on('messageerror', fail);
        worker.on('exit', (code) => {
          if (index === undefined) return;
          const id = jobs[index].body.referenceId;
          fail(Error(`Worker stopped while preparing ${id} (exit ${code})`));
        });
        let replaying = false;
        worker.on('message', async (reply: Result) => {
          if (failed || index === undefined) return;
          try {
            if (replaying)
              throw Error(
                'Duplicate reply for ' + jobs[index].body.referenceId,
              );
            const result =
              Object.getPrototypeOf(reply) === Object.prototype
                ? reply
                : (localEvidence(reply) as Result);
            const job = jobs[index];
            const fit = variantToReplay(job, result);
            if (fit && !('error' in result)) {
              replaying = true;
              const { record, row } = await prepareBody(
                job,
                recipes,
                directory,
                views,
              );
              if (failed) return;
              replaying = false;
              if (
                !isDeepStrictEqual(record, result.record) ||
                !isDeepStrictEqual(row, result.row)
              )
                throw Error(
                  'Unverified ' + fit.label + ' on ' + job.body.referenceId,
                );
            }
            receive(index, result);
            index = undefined;
            remaining--;
            if (remaining === 0) resolve();
            else dispatch();
          } catch (error) {
            fail(error);
          }
        });
        dispatch();
      }
      try {
        for (let i = 0; i < count && !failed; i++) start();
      } catch (error) {
        fail(error);
      }
    });
  } finally {
    // Drain every worker without masking the first preparation or write error.
    const stops = await Promise.allSettled(
      pool.map(async (worker) => worker.terminate()),
    );
    const failure = stops.find((stop) => stop.status === 'rejected');
    if (!failed && failure) throw failure.reason;
  }
}
