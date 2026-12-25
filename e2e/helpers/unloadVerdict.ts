/**
 * What a reload sweep proved. A trial is judged by what the server holds in
 * the end and by which page put it there. How late the page closed is a
 * number in the report: on a busy computer it says nothing about the app.
 *
 * The reloaded page sends an unsaved value again from the browser's copy. That
 * value is there in the end, but the closing page did not save it, so the
 * trial counts as undelivered (`classifyUnloadDelivery`) and fails.
 */
import { isDeepStrictEqual } from 'node:util';

import type { FinalSaveState, ReloadTiming } from './campaignUnload';
import type { DeliveryResult } from './unloadDelivery';
import type {
  CampaignRecord,
  CapturedCampaignPut,
} from './unloadFlushEvidence';

import { isJsonRecord } from './browserWriteComparison';
import { envelopeOf, sentByReloadedPage } from './unloadFlushEvidence';

export interface IJudgedTrial {
  readonly trial: number;
  readonly measured: boolean;
  readonly offsetMs: number;
  readonly app: {
    readonly timing: ReloadTiming;
    readonly after: CampaignRecord;
    readonly puts: readonly CapturedCampaignPut[];
    readonly delivery: Pick<DeliveryResult, 'class' | 'reason'>;
    /** Absent in old records. */
    readonly finalSaveState?: FinalSaveState;
  };
  readonly control: {
    readonly timing: ReloadTiming;
    readonly delivered: boolean;
  };
}

export type FinalContent = 'kept' | 'missing' | 'twice' | 'changed';

function outcomesOf(body: unknown, matchId: string): unknown[] {
  const waiting = isJsonRecord(body) ? body.pendingBattleOutcomes : undefined;
  return Array.isArray(waiting)
    ? waiting.filter((one) => isJsonRecord(one) && one.matchId === matchId)
    : [];
}

/**
 * Whether the edit is on the server in the end, once and unchanged. A record
 * from before the queued result was noted is compared with what was sent.
 */
export function finalContent({
  timing,
  after,
  puts,
}: Pick<IJudgedTrial['app'], 'timing' | 'after' | 'puts'>): FinalContent {
  const { expectedMatchId, expectedDate, queued } = timing;
  if (expectedMatchId === null)
    return after.body.currentDate === expectedDate ? 'kept' : 'missing';
  const [stored, ...more] = outcomesOf(after.body, expectedMatchId);
  if (stored === undefined) return 'missing';
  if (more.length > 0) return 'twice';
  const expected =
    queued === undefined
      ? puts.flatMap((put) =>
          outcomesOf(envelopeOf(put)?.body, expectedMatchId),
        )
      : [queued];
  return expected.length > 0 &&
    expected.every((one) => isDeepStrictEqual(one, stored))
    ? 'kept'
    : 'changed';
}

/** When the page closed, against its own ordinary save. */
export type CloseMoment =
  | 'before-the-save'
  | 'with-the-save-under-way'
  | 'after-the-save';

export function closeMoment({
  puts,
  timing,
}: Pick<IJudgedTrial['app'], 'puts' | 'timing'>): CloseMoment {
  const own = puts.filter((put) => !sentByReloadedPage(put, timing));
  if (own.every((put) => put.keepalive)) return 'before-the-save';
  return own.some((put) => put.keepalive)
    ? 'with-the-save-under-way'
    : 'after-the-save';
}

interface ISpread {
  readonly least: number;
  readonly median: number;
  readonly most: number;
}

function spread(values: readonly number[]): ISpread | null {
  const sorted = values.map(Math.round).sort((a, b) => a - b);
  return sorted.length === 0
    ? null
    : {
        least: sorted[0],
        median: sorted[Math.floor(sorted.length / 2)],
        most: sorted[sorted.length - 1],
      };
}

const closeLateness = ({ timing }: { readonly timing: ReloadTiming }) =>
  timing.pagehideMs - timing.offsetMs;

const LOST: Record<Exclude<FinalContent, 'kept'>, string> = {
  missing: 'the value is not on the server',
  twice: 'the value is on the server more than once',
  changed: 'the server holds something else than the value that was queued',
};

const NOT_SAVED: Record<Exclude<FinalSaveState, 'saved'>, string> = {
  conflict: 'the page ends with a question about a conflict',
  unsettled: 'the page never finished saving',
};

/** The verdict, every reason for it, and the numbers behind it. */
export function judgeSweep({
  trials,
  configured,
  invalid,
}: {
  readonly trials: readonly IJudgedTrial[];
  /** The measured trials the run set out to make. */
  readonly configured: number;
  /** What made a trial no test of the app: no worker, no witness, a stop. */
  readonly invalid: readonly string[];
}) {
  const measured = trials.filter((trial) => trial.measured);
  const count = <T extends string>(
    of: (trial: IJudgedTrial) => T,
    among: readonly IJudgedTrial[] = measured,
  ) => {
    const counts: Partial<Record<T, number>> = {};
    for (const trial of among) {
      const key = of(trial);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  };
  const contents = count(({ app }) => finalContent(app));
  const deliveries = count(({ app }) => app.delivery.class);
  const moments = count(({ app }) => closeMoment(app));
  const closedBefore = moments['before-the-save'] ?? 0;
  const controlLost = measured.filter(({ control }) => !control.delivered);

  // Warm-up trials are not counted, but a value lost in one is lost.
  const lost = trials.flatMap(({ trial, app }) => {
    const content = finalContent(app);
    return content === 'kept' ? [] : [`trial ${trial}: ${LOST[content]}`];
  });
  // Nor may a page be left with a save it cannot finish, wherever the value is.
  const notSaved = trials.flatMap(({ trial, app: { finalSaveState } }) =>
    finalSaveState === undefined || finalSaveState === 'saved'
      ? []
      : [`trial ${trial}: ${NOT_SAVED[finalSaveState]}`],
  );
  const unsaved = measured.flatMap(({ trial, app: { delivery } }) =>
    delivery.class === 'undelivered' || delivery.class === 'unattributable'
      ? [`trial ${trial}: ${delivery.class}: ${delivery.reason}`]
      : [],
  );
  const provesNothing = [
    ...invalid,
    ...(measured.length < Math.max(configured, 100)
      ? [`only ${measured.length} trials were measured`]
      : []),
    ...(controlLost.length < measured.length / 2 || measured.length === 0
      ? [
          `the control without the app's fix lost only ${controlLost.length} of ${measured.length} writes, so this browser does not show the fault`,
        ]
      : []),
    ...(closedBefore < measured.length / 2
      ? [
          `only ${closedBefore} of ${measured.length} pages closed before their ordinary save`,
        ]
      : []),
  ].map((reason) => `proves nothing: ${reason}`);
  const failures = [...lost, ...notSaved, ...unsaved, ...provesNothing];
  return {
    verdict:
      lost.length + notSaved.length + unsaved.length > 0
        ? 'FAIL'
        : provesNothing.length > 0
          ? 'PROVES NOTHING'
          : 'PASS',
    failures,
    counts: {
      measured: measured.length,
      valuesLost: lost.length,
      contents,
      undelivered: deliveries.undelivered ?? 0,
      unattributable: deliveries.unattributable ?? 0,
      deliveries,
      controlLost: controlLost.length,
      finalSaveStates: count(
        ({ app }) => app.finalSaveState ?? 'not recorded',
        trials,
      ),
    },
    moments,
    closedLateMs: {
      app: spread(measured.map(({ app }) => closeLateness(app))),
      control: spread(measured.map(({ control }) => closeLateness(control))),
    },
    /** What became of each planned moment. */
    delays: [...new Set(measured.map(({ offsetMs }) => offsetMs))].map(
      (offsetMs) => {
        const ofDelay = measured.filter((trial) => trial.offsetMs === offsetMs);
        return {
          offsetMs,
          closedAtMs: spread(ofDelay.map(({ app }) => app.timing.pagehideMs)),
          moments: count(({ app }) => closeMoment(app), ofDelay),
          deliveries: count(({ app }) => app.delivery.class, ofDelay),
        };
      },
    ),
  };
}
