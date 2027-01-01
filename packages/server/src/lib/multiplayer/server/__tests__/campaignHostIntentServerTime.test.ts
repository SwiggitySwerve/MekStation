/**
 * Server time of a GM command on the campaign host-intent path, by step,
 * at a short and a long campaign log (roadmap unit U89; the UAT round 1
 * diagnosis, mode 2 of F-perf-E2E-71-72-73).
 *
 * Real SQLite on a temp file through the U35e fixture, a journal-native
 * campaign, a co-op host registered in the shared registry (its store is
 * the production selector's journal store with the record rewrite), and the
 * socket binder bound the way server.js binds it: the production membership
 * port, the grant channel left to its SQLite default, a GM socket, a guest
 * joined by room code and a grantee joined by grant token. The log is grown
 * to N events by the host's own commit path before any socket joins.
 *
 * Each measured GM command is one CampaignHostIntent frame (SpendFunds or
 * AdvanceDay); the guest confirms each view, and the command counts until
 * that confirmation is applied. Steps are timed by
 * wrapping the functions from the test only (no product instrumentation):
 * the heal read, the gate and commit highest-sequence reads, the gate,
 * appendCommandBatch, the record rewrite inside it, publish, the grant
 * wake's journal reads after publish, and, for a host
 * PUT through the item route, the adoption's two reads. The database work of
 * each step is counted the same way.
 *
 * Sizes come from U89_LOG_SIZES (default 50,1000). Samples and per-step
 * medians are written to <U35E_ROWS_DIR>/u89-server-time-<U89_RUN>.json.
 */

import { performance } from 'node:perf_hooks';

import {
  createJournalNative,
  flushMeasurements,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';

import {
  GUEST,
  HOST,
  MATCH_ID,
  MEASURED,
  PERF_ASSERTIONS,
  PUTS,
  ROOM,
  WARM_UP,
  clearMeasurement,
  command,
  hostPut,
  instrument,
  joined,
  joinedByGrant,
  medians,
  seed,
  type Steps,
} from './campaignHostIntentServerTime.test-helpers';

const SIZES = (process.env.U89_LOG_SIZES ?? '50,1000').split(',').map(Number);
const perfIt = PERF_ASSERTIONS ? it : it.skip;

const results: Record<string, unknown> = {
  sizes: SIZES,
  run: process.env.U89_RUN ?? null,
  timingsEnabled: PERF_ASSERTIONS,
};

describe('U89 campaign host-intent server time by step and log size', () => {
  useTempCampaignDatabase('u89-server-time-');

  beforeEach(() => {
    if (!PERF_ASSERTIONS) {
      jest.spyOn(performance, 'now').mockImplementation(() => {
        throw new Error(
          'U89 unit scenarios must not collect wall-clock timings',
        );
      });
    }
  });

  afterEach(() => {
    clearMeasurement();
    _resetCampaignHostRegistry();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await flushMeasurements(
      `u89-server-time-${process.env.U89_RUN ?? 'local'}`,
      results,
    );
  });

  it.each(SIZES)(
    'executes GM commands, guest delivery and host PUTs at a %i-event log',
    async (size) => {
      const id = `u89-log-${size}`;
      const { record } = await createJournalNative(id);
      const entry = await getCampaignHostRegistry().register(MATCH_ID, {
        campaignId: id,
        hostPlayerId: HOST,
        roomCode: ROOM,
        state: authoritativeStateFromSerializedCampaign(record),
      });
      await seed(entry, size);
      const eventsAtStart = (
        await entry.host.getEventLog().getCampaignEvents(0)
      ).length;
      const gm = await joined(HOST, 'host');
      const guest = await joined(GUEST, 'guest');
      const { socket: grantee } = await joinedByGrant(id);
      instrument(entry);

      let index = 0;
      for (const kind of WARM_UP)
        await command(entry, gm, guest, grantee, kind, (index += 1));
      const samples: Steps[] = [];
      for (const kind of MEASURED) {
        samples.push({
          ...(await command(entry, gm, guest, grantee, kind, (index += 1))),
          advanceDay: kind === 'AdvanceDay' ? 1 : 0,
        });
      }
      await hostPut(id);
      const puts: Steps[] = [];
      for (let put = 0; put < PUTS; put += 1) puts.push(await hostPut(id));

      const eventsAtEnd = (await entry.host.getEventLog().getCampaignEvents(0))
        .length;
      results[String(size)] = {
        eventsAtStart,
        eventsAtEnd,
        commandMedians: medians(samples),
        spendFundsMedians: medians(
          samples.filter((sample) => sample.advanceDay === 0),
        ),
        advanceDayMedians: medians(
          samples.filter((sample) => sample.advanceDay === 1),
        ),
        putMedians: medians(puts),
        samples,
        puts,
      };

      expect(eventsAtStart).toBe(size);
      expect(eventsAtEnd).toBeGreaterThan(eventsAtStart);
      expect(samples).toHaveLength(MEASURED.length);
      expect(puts).toHaveLength(PUTS);
      expect(samples.every((sample) => sample.refused === 0)).toBe(true);
      expect(samples.every((sample) => sample.deliveredEvents > 0)).toBe(true);
      // A median skips a command that missed the step; none may.
      expect(
        samples.every((sample) => sample.commitHighestSequenceWork > 0),
      ).toBe(true);
      expect(puts.every((put) => put.putStatus === 200)).toBe(true);
      if (PERF_ASSERTIONS) {
        expect(
          samples.every((sample) => Number.isFinite(sample.deliverToGuest)),
        ).toBe(true);
      } else {
        expect(performance.now).not.toHaveBeenCalled();
        expect(samples.every((sample) => !('deliverToGuest' in sample))).toBe(
          true,
        );
        expect(puts.every((put) => !('putRoute' in put))).toBe(true);
      }
    },
    600_000,
  );

  // A step grows when its median database work on the long log exceeds the
  // median on the short log; a step the run did not record grows. Work instead
  // of milliseconds, because a busy computer doubles a time of a few
  // milliseconds without any extra read.
  const [short, long] = [SIZES[0], SIZES[SIZES.length - 1]];
  /** A measured median, or null when the run did not record it. */
  const medianAt = (size: number, group: string, step: string): number | null =>
    (
      results[String(size)] as
        | Record<string, Record<string, number | null>>
        | undefined
    )?.[group]?.[step] ?? null;
  /** Each [group, step] pair's medians on both logs and whether `over` them. */
  const rowsOf = (
    pairs: readonly (readonly [string, string])[],
    over: (short: number, long: number) => boolean,
  ) =>
    pairs.map(([group, step]) => {
      const [a, b] = [short, long].map((size) => medianAt(size, group, step));
      return {
        step,
        short: a,
        long: b,
        over: a === null || b === null || over(a, b),
      };
    });

  // U89: the reads that fix owns. U98: the grant wake after publish (its
  // journal page reads and the epoch's sequence assignment). Last everything
  // else a command does, from the GM's frame in to the guest's confirmation,
  // except the append itself.
  it('a command reads no more of the log when the log is longer', () => {
    const rows = rowsOf(
      [
        ['commandMedians', 'healReadWork'],
        ['commandMedians', 'gateHighestSequenceWork'],
        ['commandMedians', 'commitHighestSequenceWork'],
        ['putMedians', 'adoptHighestSequenceWork'],
        ['commandMedians', 'journalReadStreamWork'],
        ['commandMedians', 'grantAssignSequencesWork'],
        ['commandMedians', 'outsideAppendWork'],
      ],
      (a, b) => b > a,
    );
    results.growth = { short, long, rows };
    expect(short).toBeLessThan(long);
    expect(rows.filter((row) => row.over)).toEqual([]);
  });

  // The append reads the whole log on purpose: it checks the history before it
  // writes (each event and its entity reference) and folds the stored record
  // from it (each payload). Three rows an event; a fourth is a read too many.
  it('the append reads each event of the log no more than it needs', () => {
    const rows = rowsOf(
      [['commandMedians', 'appendCommandBatchWork']],
      (a, b) => b - a > 3 * (long - short),
    );
    results.appendGrowth = { short, long, rows };
    expect(rows.filter((row) => row.over)).toEqual([]);
  });

  perfIt('a command stays under the absolute 50 ms ceilings', () => {
    const rows = rowsOf(
      [
        ['commandMedians', 'recordRewrite'],
        ['commandMedians', 'serverTotalWithoutRecordRewrite'],
        ['putMedians', 'adoptHighestSequence'],
      ],
      (a, b) => a > 50 || b > 50,
    );
    results.ceilings = { short, long, rows };
    expect(rows.filter((row) => row.over)).toEqual([]);
  });
});
