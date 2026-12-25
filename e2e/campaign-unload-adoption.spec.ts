/**
 * Real-server, same-context reload sweep. Nightly discovers this file; it is
 * intentionally absent from the explicit PR census. Default proof: 100 measured
 * pairs PER mutation (date and battle outcome).
 *
 * Judged by content (`judgeSweep`): after each reload the server must end up
 * with the value once, as it was sent, and a save of the CLOSING page must have
 * put it there. The reloaded page sends an unsaved value again; that alone is
 * undelivered. Delivery requires observation or an unbroken captured CAS chain.
 * The page after the reload must end saved, without a question to the player.
 *
 * How late a page closes is reported and decides nothing: it depends on how
 * busy the computer is. So does the split between the page-close save and the
 * ordinary save, above all at 2000 ms, where the ordinary save is due.
 *
 * A run PROVES NOTHING, and fails, when the bare fetch-listener positive
 * control keeps more than half its writes, when fewer than half of the pages
 * closed before their ordinary save, or when a trial had no worker or no
 * witness.
 *
 * Browser request reports are never arrival evidence. The outside witness of
 * the page's writes is the loopback relay it uses: since Playwright 1.66 the
 * browser no longer reports a closing document's write.
 * Tab-close control: campaign-crash-window-flush.spec.ts (unchanged).
 * @tags @campaign
 */
import { expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';

import { seedSavedCampaign } from './helpers/campaignFlow';
import {
  openControlledHome,
  probeController,
  reloadAtOffset,
  waitForCleanCampaign,
  waitForFinalSave,
  type ControllerProbe,
  type FinalSaveState,
  type ReloadTiming,
} from './helpers/campaignUnload';
import { test } from './helpers/relayedTest';
import {
  classifyUnloadDelivery,
  type CampaignPollTrace,
  type ContextCampaignWrite,
} from './helpers/unloadDelivery';
import {
  assessFlushAcceptance,
  captureCampaignPuts,
  readCampaignRecord,
  readCapturedPuts,
  resetCapturedPuts,
  type CampaignRecord,
  type CapturedCampaignPut,
} from './helpers/unloadFlushEvidence';
import {
  captureContextCampaignWrites,
  outsideWrites,
  startCampaignPoll,
  WARM_PROBE_PATH,
} from './helpers/unloadObservation';
import { startUnloadPositiveControl } from './helpers/unloadPositiveControl';
import { finalContent, judgeSweep } from './helpers/unloadVerdict';

const OFFSETS_MS = [40, 100, 250, 500, 1000, 1500, 1900, 2000] as const;
const MEASURED_TRIALS = Number(process.env.MEKSTATION_UNLOAD_TRIALS ?? '100');
if (!Number.isSafeInteger(MEASURED_TRIALS) || MEASURED_TRIALS < 1) {
  throw new Error('MEKSTATION_UNLOAD_TRIALS must be a positive safe integer');
}
const WARMUP_TRIALS = 2;
/** Longer than the ordinary save waits, so a late second write is seen too. */
const OBSERVATION_MS = 3000;
/** For a busy computer. A value that is not there by then is lost. */
const FINAL_CONTENT_MS = 30_000;

test.describe.configure({
  timeout: 60_000 + MEASURED_TRIALS * 30_000,
  retries: 0,
});
test.use({ serviceWorkers: 'allow' });

interface Trial {
  trial: number;
  measured: boolean;
  offsetMs: number;
  campaignId: string;
  app: {
    controller: ControllerProbe;
    timing: ReloadTiming;
    before: CampaignRecord;
    after: CampaignRecord;
    puts: CapturedCampaignPut[];
    contextWrites: ContextCampaignWrite[];
    workerTraffic: ReturnType<
      typeof captureContextCampaignWrites
    >['workerTraffic'];
    poll: CampaignPollTrace;
    delivery: ReturnType<typeof classifyUnloadDelivery>;
    flushAcceptance: ReturnType<typeof assessFlushAcceptance>;
    valuesPresent: boolean;
    finalSaveState: FinalSaveState;
  };
  control: {
    controller: ControllerProbe;
    timing: ReloadTiming;
    arrivals: { trial: string; bytes: number }[];
    delivered: boolean;
  };
}

for (const mutation of ['date', 'battle-outcome'] as const) {
  test(`${mutation} same-context reload sweep loses zero app writes with a losing positive control @campaign`, async ({
    page,
    context,
    request,
    browser,
    link,
  }, testInfo) => {
    const control = await startUnloadPositiveControl();
    const controlPage = await context.newPage();
    const trials: Trial[] = [];
    const campaignIds: string[] = [];
    const harnessErrors: string[] = [];
    const startedAt = performance.now();
    const contextCapture = captureContextCampaignWrites(context);
    let activePoll: Awaited<ReturnType<typeof startCampaignPoll>> | undefined;
    const offsets = [
      ...Array<number>(WARMUP_TRIALS).fill(40),
      ...Array.from(
        { length: MEASURED_TRIALS },
        (_, index) => OFFSETS_MS[index % OFFSETS_MS.length],
      ),
    ];
    const readCampaign = async (id: string): Promise<CampaignRecord> => {
      const response = await request.get(`/api/campaigns/${id}`, {
        headers: { 'Cache-Control': 'no-cache, no-store', Pragma: 'no-cache' },
        maxRedirects: 0,
        timeout: FINAL_CONTENT_MS,
      });
      try {
        expect(response.status()).toBe(200);
        return readCampaignRecord(await response.json());
      } finally {
        await response.dispose();
      }
    };
    const recordPath = testInfo.outputPath('unload-sweep.json');
    /** Writes all there is so far, so a run that stops leaves its record. */
    const saveRecord = (incompletePoll: CampaignPollTrace | null = null) => {
      const { verdict, failures, ...numbers } = judgeSweep({
        trials,
        configured: MEASURED_TRIALS,
        invalid: harnessErrors,
      });
      const { counts, moments, closedLateMs } = numbers;
      const elapsedMs = performance.now() - startedAt;
      const proofSide =
        process.env.MEKSTATION_UNLOAD_PROOF_SIDE ?? 'unspecified';
      const summary = `[campaign-unload-sweep] ${proofSide} ${mutation} ${verdict}: ${JSON.stringify({ ...counts, moments, closedLateMs })}; runtime ${Math.round(elapsedMs)} ms`;
      writeFileSync(
        recordPath,
        JSON.stringify({
          summary,
          verdict,
          failures,
          mutation,
          proofSide,
          elapsedMs,
          ...numbers,
          browserVersion: browser.version(),
          warmupTrials: WARMUP_TRIALS,
          configuredMeasuredTrials: MEASURED_TRIALS,
          delaysMs: OFFSETS_MS,
          observationMs: OBSERVATION_MS,
          controlOrigin: control.origin,
          harnessErrors,
          incompletePoll,
          pollIntervalMs: 75,
          contextCaptureAvailable: contextCapture.available,
          contextCaptureStartedEpochMs: contextCapture.startedEpochMs,
          contextWrites: contextCapture.writes,
          workerTraffic: contextCapture.workerTraffic,
          trials,
        }),
      );
      return { failures, summary };
    };
    try {
      await captureCampaignPuts(page);
      // A page that loads while the worker takes over can stay without one.
      await openControlledHome(page);
      for (const [index, offsetMs] of offsets.entries()) {
        const trialId = `${mutation}-trial-${index + 1}`;
        // Reuse both pages AND their browser context across the whole sweep.
        // Every trial gets a fresh server row; warm-up does real edits/discards.
        const campaignId = await seedSavedCampaign(page, `Unload ${trialId}`);
        campaignIds.push(campaignId);
        await waitForCleanCampaign(page);
        await controlPage.goto(control.origin);
        const workerTrafficStart = contextCapture.workerTraffic.length;
        const [appController, controlController] = await Promise.all([
          probeController(page, `${WARM_PROBE_PATH}?warm=${index}`),
          probeController(controlPage, `/warm-fetch?trial=${index}`),
        ]);
        for (const [arm, probe, script] of [
          ['app', appController, '/service-worker.js'],
          ['control', controlController, '/sw.js'],
        ] as const) {
          if (
            !probe.beforeFetch.controlled ||
            !probe.afterFetch.controlled ||
            // The app registers /service-worker.js?build=<id>.
            new URL(probe.afterFetch.scriptURL ?? 'about:blank').pathname !==
              script ||
            probe.beforeFetch.scriptURL !== probe.afterFetch.scriptURL ||
            probe.afterFetch.state !== 'activated' ||
            probe.warmFetchStatus !== 200 ||
            probe.visibilityState !== 'visible'
          ) {
            harnessErrors.push(
              `${trialId} ${arm}: invalid controller/fetch/visibility probe`,
            );
          }
        }
        const warmWorkerObserved = contextCapture.workerTraffic
          .slice(workerTrafficStart)
          .some(
            (entry) =>
              new URL(entry.url).pathname === WARM_PROBE_PATH &&
              new URL(entry.url).searchParams.get('warm') === String(index),
          );
        if (!warmWorkerObserved)
          harnessErrors.push(
            `${trialId}: warm SW-owned GET not visible in context events`,
          );
        const before = await readCampaign(campaignId);
        await resetCapturedPuts(page);
        const contextStart = contextCapture.writes.length;
        const relayStart = link.writes.length;
        // Begin polling OUTSIDE the page worker before reload() can be called.
        activePoll = await startCampaignPoll(() => readCampaign(campaignId));
        const [appTiming, controlTiming] = await Promise.all([
          reloadAtOffset(
            page,
            offsetMs,
            null,
            mutation === 'battle-outcome' ? `unload-match-${campaignId}` : null,
          ),
          reloadAtOffset(controlPage, offsetMs, trialId),
        ]);
        // Judge what the server has when all is quiet, however long that takes
        // here. Never fail on the first loss and truncate the census.
        await waitForFinalSave(page, FINAL_CONTENT_MS);
        await page.waitForTimeout(OBSERVATION_MS);
        const finalSaveState = await waitForFinalSave(page, FINAL_CONTENT_MS);
        const contentOf = (record: CampaignRecord) =>
          finalContent({ timing: appTiming, after: record, puts: [] });
        // A write of the closed page can still be on its way.
        await expect
          .poll(async () => contentOf(await readCampaign(campaignId)), {
            timeout: FINAL_CONTENT_MS,
          })
          .not.toBe('missing')
          .catch(() => undefined);
        const after = await readCampaign(campaignId);
        const poll = await activePoll.stop();
        activePoll = undefined;
        const puts = (await readCapturedPuts(page)).filter(
          (put) => new URL(put.url).pathname === `/api/campaigns/${campaignId}`,
        );
        const flushAcceptance = assessFlushAcceptance(puts, before, after);
        const contextWrites = outsideWrites(
          link.writes.slice(relayStart),
          contextCapture.writes.slice(contextStart),
          contextCapture.startedEpochMs,
        ).filter(
          (write) =>
            new URL(write.url).pathname === `/api/campaigns/${campaignId}`,
        );
        const valuesPresent = contentOf(after) !== 'missing';
        const delivery = classifyUnloadDelivery({
          puts,
          before,
          after,
          valuesPresent,
          poll,
          contextWrites,
          captureAvailable: contextCapture.available && warmWorkerObserved,
          timing: appTiming,
        });
        if (!delivery.eligible)
          harnessErrors.push(`${trialId}: invalid poll/context capture`);
        const arrivals = control.arrivals.filter(
          (arrival) => arrival.trial === trialId,
        );
        trials.push({
          trial: index + 1,
          measured: index >= WARMUP_TRIALS,
          offsetMs,
          campaignId,
          app: {
            controller: appController,
            timing: appTiming,
            before,
            after,
            puts,
            contextWrites,
            workerTraffic:
              contextCapture.workerTraffic.slice(workerTrafficStart),
            poll,
            delivery,
            flushAcceptance,
            valuesPresent,
            finalSaveState,
          },
          control: {
            controller: controlController,
            timing: controlTiming,
            arrivals,
            delivered: arrivals.length > 0,
          },
        });
        saveRecord();
      }
    } catch (error) {
      harnessErrors.push(
        `stopped: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    } finally {
      const incompletePoll = activePoll ? await activePoll.stop() : null;
      contextCapture.stop();
      const { failures, summary } = saveRecord(incompletePoll);
      process.stdout.write(`${summary}\n`);
      await testInfo.attach('same-context-unload-sweep', {
        contentType: 'application/json',
        path: recordPath,
      });
      expect.soft(failures, 'inspect unload-sweep.json').toEqual([]);
      // Close selected documents before deletion: a teardown flush must not
      // recreate a row. Keep every row until all measurements have finished.
      try {
        await page.close({ runBeforeUnload: true });
        await controlPage.close({ runBeforeUnload: true });
        for (const id of campaignIds)
          await request.delete(`/api/campaigns/${id}`);
      } finally {
        await control.close();
      }
    }
  });
}

test('warm reload with nothing pending sends zero PUTs @campaign', async ({
  page,
  request,
  link,
}) => {
  await openControlledHome(page);
  const campaignId = await seedSavedCampaign(page, 'Unload clean control');
  try {
    await waitForCleanCampaign(page);
    await probeController(page, `/api/campaigns/${campaignId}?warm=clean`);
    const campaignWrites = () =>
      link.writes.filter((write) =>
        new URL(write.url).pathname.startsWith(`/api/campaigns/${campaignId}`),
      ).length;
    // The adoption that made the row: the relay does see this page's writes.
    const before = campaignWrites();
    expect(before).toBeGreaterThan(0);
    await page.reload();
    await waitForCleanCampaign(page);
    await page.waitForTimeout(2500);
    expect(campaignWrites()).toBe(before);
  } finally {
    await page.close({ runBeforeUnload: true });
    await request.delete(`/api/campaigns/${campaignId}`);
  }
});
