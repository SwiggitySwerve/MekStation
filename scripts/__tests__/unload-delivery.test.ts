import {
  classifyUnloadDelivery,
  type CampaignPollTrace,
  type ContextCampaignWrite,
} from '../../e2e/helpers/unloadDelivery';
import {
  assessFlushAcceptance,
  type CampaignRecord,
  type CapturedCampaignPut,
} from '../../e2e/helpers/unloadFlushEvidence';
import { startCampaignPoll } from '../../e2e/helpers/unloadObservation';
import {
  finalContent,
  judgeSweep,
  type IJudgedTrial,
} from '../../e2e/helpers/unloadVerdict';

const before: CampaignRecord = {
  version: 1,
  savedAt: 'before',
  body: { currentDate: 'day-1' },
};
function put(base: number, keepalive = false): CapturedCampaignPut {
  return {
    url: 'http://localhost/api/campaigns/test',
    keepalive,
    documentTimeMs: 10,
    postData: JSON.stringify({
      baseVersion: base,
      envelope: {
        savedAt: `save-${base}`,
        body: { currentDate: 'day-2', nested: { value: base } },
      },
    }),
  };
}
function record(base: number): CampaignRecord {
  return {
    version: base + 1,
    savedAt: `save-${base}`,
    body: { currentDate: 'day-2', nested: { value: base } },
  };
}
function context(puts: CapturedCampaignPut[]): ContextCampaignWrite[] {
  return puts.map((p) => ({
    url: p.url,
    postData: p.postData,
    method: 'PUT',
    elapsedMs: 10,
    serviceWorker: null,
    resourceType: 'fetch',
    status: null,
    failure: null,
    finishedMs: null,
  }));
}
function poll(records: CampaignRecord[]): CampaignPollTrace {
  return {
    startedEpochMs: 0,
    versions: records.map((r, i) => ({ elapsedMs: i * 75, record: r })),
    samples: records.map((r, i) => ({
      startedMs: i * 75,
      elapsedMs: i * 75 + 1,
      version: r.version,
    })),
    errors: [],
    stoppedMs: records.length * 75,
  };
}
function input() {
  const puts = [put(1, true), put(2)];
  return {
    puts,
    before,
    after: record(2),
    valuesPresent: true,
    poll: poll([before, record(1), record(2)]),
    contextWrites: context(puts),
    captureAvailable: true,
  };
}

test('directly observes b+1 even after replacement document overwrites it', () => {
  expect(classifyUnloadDelivery(input())).toMatchObject({
    class: 'delivered-observed',
    eligible: true,
    firstObservedMs: 75,
    pollMissedVersions: [],
  });
});
test('infers an unbroken chain when the poll skips its intermediate version', () => {
  const trial = input();
  trial.poll = poll([before, record(2)]);
  expect(classifyUnloadDelivery(trial)).toMatchObject({
    class: 'delivered-by-chain',
    eligible: true,
    firstObservedMs: null,
    pollMissedVersions: [2],
  });
});
test('historical chain without poll/context is classified but never eligible', () => {
  const { poll: _poll, contextWrites: _writes, ...trial } = input();
  expect(classifyUnloadDelivery(trial)).toMatchObject({
    class: 'delivered-by-chain',
    eligible: false,
  });
});
test('values missing after later writes remain undelivered despite transient observation', () => {
  expect(
    classifyUnloadDelivery({ ...input(), valuesPresent: false }),
  ).toMatchObject({ class: 'undelivered' });
});
test.each([
  'gap',
  'duplicate',
  'several-flushes',
  'missing-flush',
  'wrong-final-version',
  'wrong-final-body',
  'wrong-final-savedAt',
  'uncaptured-poll-version',
  'wrong-poll-body',
  'wrong-poll-savedAt',
  'poll-regression',
  'poll-error',
  'empty-poll',
  'missing-context',
  'extra-frame-put',
  'sw-put',
  'beacon',
  'unavailable-capture',
  'malformed-put',
  'missing-envelope-fields',
])('fails closed for %s', (fault) => {
  const trial = input();
  switch (fault) {
    case 'gap':
      trial.puts[1] = put(3);
      break;
    case 'duplicate':
      trial.puts[1] = put(1);
      break;
    case 'several-flushes':
      trial.puts[1].keepalive = true;
      break;
    case 'missing-flush':
      trial.puts[0].keepalive = false;
      break;
    case 'wrong-final-version':
      trial.after.version = 4;
      break;
    case 'wrong-final-body':
      trial.after.body.nested = { value: 9 };
      break;
    case 'wrong-final-savedAt':
      trial.after.savedAt = 'different';
      break;
    case 'uncaptured-poll-version':
      trial.poll = poll([before, record(3), record(2)]);
      break;
    case 'wrong-poll-body':
      trial.poll.versions[1].record.body.nested = { value: 9 };
      break;
    case 'wrong-poll-savedAt':
      trial.poll.versions[1].record.savedAt = 'other';
      break;
    case 'poll-regression':
      trial.poll = poll([record(2), record(1)]);
      break;
    case 'poll-error':
      trial.poll.errors.push({ elapsedMs: 100, message: 'timeout' });
      break;
    case 'empty-poll':
      trial.poll = poll([]);
      break;
    case 'missing-context':
      trial.contextWrites.pop();
      break;
    case 'extra-frame-put':
      trial.contextWrites.push(context([put(2)])[0]);
      break;
    case 'sw-put':
      trial.contextWrites.push({
        ...context([put(2)])[0],
        serviceWorker: 'http://localhost/service-worker.js',
      });
      break;
    case 'beacon':
      trial.contextWrites.push({
        ...context([put(2)])[0],
        method: 'POST',
        resourceType: 'ping',
      });
      break;
    case 'unavailable-capture':
      trial.captureAvailable = false;
      break;
    case 'missing-envelope-fields':
      trial.puts[0].postData = JSON.stringify({ baseVersion: 1, envelope: {} });
      trial.contextWrites = context(trial.puts);
      trial.poll = poll([before, record(2)]);
      break;
    case 'malformed-put':
      trial.puts[1].postData = 'not json';
      break;
  }
  expect(classifyUnloadDelivery(trial).class).toBe('unattributable');
});
test('one delivered flush needs no later PUT', () => {
  const puts = [put(1, true)];
  expect(
    classifyUnloadDelivery({
      ...input(),
      puts,
      after: record(1),
      poll: poll([before, record(1)]),
      contextWrites: context(puts),
    }).class,
  ).toBe('delivered-observed');
});

test('retained strict-final-row diagnostic still rejects later overwrites', () => {
  const trial = input();
  expect(assessFlushAcceptance(trial.puts, before, trial.after).accepted).toBe(
    false,
  );
  expect(
    assessFlushAcceptance([put(1, true)], before, record(1)),
  ).toMatchObject({
    accepted: true,
    bodyMatches: true,
    savedAtMatches: true,
    expectedVersion: 2,
  });
});

test('poll completes its first GET before returning, records later versions and stops', async () => {
  let calls = 0;
  let resolveSecond: () => void = () => {};
  const second = new Promise<void>((resolve) => {
    resolveSecond = resolve;
  });
  const active = await startCampaignPoll(async () => {
    calls++;
    if (calls === 2) resolveSecond();
    return calls === 1 ? before : record(1);
  });
  expect(active.trace.samples).toHaveLength(1);
  await second;
  const trace = await active.stop();
  expect(trace.versions.map(({ record: r }) => r.version)).toEqual([1, 2]);
  expect(trace.errors).toEqual([]);
  expect(trace.stoppedMs).toBeGreaterThan(0);
});

test('poll preserves read failures instead of disguising them as stale rows', async () => {
  const active = await startCampaignPoll(async () => {
    throw new Error('GET failed');
  });
  const trace = await active.stop();
  expect(trace.samples).toEqual([]);
  expect(trace.errors[0].message).toBe('GET failed');
});

function ordinaryInput() {
  const ordinary = {
    ...put(1),
    sinceEditMs: 2000,
    sincePagehideMs: null as number | null,
  };
  return {
    ...input(),
    puts: [ordinary],
    after: record(1),
    poll: poll([before, record(1)]),
    contextWrites: context([ordinary]),
    timing: {
      expectedDate: 'day-2',
      expectedMatchId: null as string | null,
      editEpochMs: 1000,
      pagehideMs: 2000,
    },
  };
}

test('ordinary save directly observed at b+1 at pagehide has its own class', () => {
  expect(classifyUnloadDelivery(ordinaryInput())).toMatchObject({
    class: 'delivered-observed-ordinary-save',
    eligible: true,
    firstObservedMs: 75,
  });
});

test('ordinary save can beat a competing keepalive at the same base', () => {
  const trial = ordinaryInput();
  const flush = put(1, true);
  flush.postData = (flush.postData ?? '').replace(
    '"savedAt":"save-1"',
    '"savedAt":"later-flush"',
  );
  trial.puts.push({ ...flush, sinceEditMs: 2001, sincePagehideMs: 1 });
  trial.contextWrites = context(trial.puts);
  expect(classifyUnloadDelivery(trial).class).toBe(
    'delivered-observed-ordinary-save',
  );
});

/** An ordinary save leaves just before the flush, and the server takes the flush. */
function flushFirstInput() {
  const late = {
    ...put(1),
    sinceEditMs: 1999,
    sincePagehideMs: null as number | null,
  };
  late.postData = (late.postData ?? '').replace('save-1', 'late-save');
  const flush = { ...put(1, true), sinceEditMs: 2001, sincePagehideMs: 1 };
  const puts = [late, flush];
  return { ...ordinaryInput(), puts, contextWrites: context(puts) };
}

test.each([
  ['arrives late', true],
  ['is cut off by the closing page', false],
])(
  'the flush is delivered when the ordinary save before it %s',
  (_what, arrives) => {
    const trial = flushFirstInput();
    if (!arrives) trial.contextWrites.shift();
    expect(classifyUnloadDelivery(trial)).toMatchObject({
      class: 'delivered-observed',
      eligible: true,
      firstObservedMs: 75,
      chainVersions: [2],
    });
  },
);

test.each([
  'flush-not-observed',
  'other-body-stored',
  'other-savedAt-stored',
  'flush-at-another-base',
  'save-at-another-base',
  'identical-save',
  'save-after-the-flush',
  'worker-write-like-the-flush',
  'missing-flush-receipt',
  'extra-writer',
  'later-uncaptured-version',
  'failed-poll',
  'unavailable-capture',
])('a flush that beat an ordinary save fails closed for %s', (fault) => {
  const trial = flushFirstInput();
  const rebase = (index: number) => {
    const sent = trial.puts[index];
    sent.postData = (sent.postData ?? '').replace(
      '"baseVersion":1',
      '"baseVersion":0',
    );
    trial.contextWrites = context(trial.puts);
  };
  switch (fault) {
    case 'flush-not-observed':
      trial.poll = poll([before]);
      break;
    case 'other-body-stored':
      trial.poll.versions[1].record.body.nested = { value: 'other' };
      break;
    case 'other-savedAt-stored':
      trial.poll.versions[1].record.savedAt = 'other';
      break;
    case 'flush-at-another-base':
      rebase(1);
      break;
    case 'save-at-another-base':
      rebase(0);
      break;
    case 'identical-save':
      trial.puts[0].postData = trial.puts[1].postData;
      trial.puts[0].sinceEditMs = 2001;
      trial.contextWrites = context(trial.puts);
      break;
    case 'save-after-the-flush':
      trial.puts.reverse();
      trial.puts[1].sinceEditMs = 2002;
      trial.contextWrites = context(trial.puts);
      break;
    case 'worker-write-like-the-flush':
      trial.contextWrites[1].serviceWorker = 'http://localhost/sw.js';
      break;
    case 'missing-flush-receipt':
      trial.contextWrites.pop();
      break;
    case 'extra-writer':
      trial.contextWrites.push(context([put(2)])[0]);
      break;
    case 'later-uncaptured-version':
      trial.after = record(2);
      trial.poll = poll([before, record(1), record(2)]);
      break;
    case 'failed-poll':
      trial.poll.errors.push({ elapsedMs: 100, message: 'timeout' });
      break;
    case 'unavailable-capture':
      trial.captureAvailable = false;
      break;
  }
  expect(classifyUnloadDelivery(trial).class).toBe('unattributable');
});

test('a flush that beat an ordinary save does not hide a lost edit', () => {
  expect(
    classifyUnloadDelivery({ ...flushFirstInput(), valuesPresent: false })
      .class,
  ).toBe('undelivered');
});

test('ordinary save proves the pending outcome with the expected matchId', () => {
  const trial = ordinaryInput();
  trial.timing.expectedMatchId = 'match-edited';
  const body = {
    ...record(1).body,
    pendingBattleOutcomes: [{ matchId: 'match-edited' }],
  };
  trial.puts[0].postData = JSON.stringify({
    baseVersion: 1,
    envelope: { savedAt: 'save-1', body },
  });
  trial.after = { ...record(1), body };
  trial.poll = poll([before, trial.after]);
  trial.contextWrites = context(trial.puts);
  expect(classifyUnloadDelivery(trial).class).toBe(
    'delivered-observed-ordinary-save',
  );
});

test.each([false, true])(
  'ordinary save edit never reached server remains undelivered (captured: %s)',
  (captured) => {
    const trial = ordinaryInput();
    if (!captured) trial.puts = [];
    trial.after = before;
    trial.poll = poll([before]);
    trial.valuesPresent = false;
    expect(classifyUnloadDelivery(trial).class).toBe('undelivered');
  },
);

test.each([
  'uncaptured-writer',
  'after-pagehide',
  'after-pagehide-capture-clock',
  'missing-date-edit',
  'missing-outcome-edit',
  'different-savedAt',
  'different-body',
  'no-direct-observation',
  'wrong-observed-version',
  'wrong-base',
  'keepalive-only',
  'missing-timing',
  'missing-dispatch-time',
  'invalid-dispatch-time',
  'identical-competitor',
  'missing-context-receipt',
  'failed-poll',
  'unavailable-capture',
])('ordinary save fails closed for %s', (fault) => {
  const trial = ordinaryInput();
  switch (fault) {
    case 'uncaptured-writer':
      trial.puts = [];
      break;
    case 'after-pagehide':
      trial.puts[0].sinceEditMs = 2000.01;
      break;
    case 'after-pagehide-capture-clock':
      // The timing listener runs later than the fetch capture's listener.
      trial.puts[0].sinceEditMs = 1999;
      trial.puts[0].sincePagehideMs = 0.01;
      break;
    case 'missing-date-edit':
      trial.timing.expectedDate = 'day-3';
      break;
    case 'missing-outcome-edit':
      // The date matches but must not stand in for the missing outcome.
      trial.timing.expectedMatchId = 'match-edited';
      break;
    case 'different-savedAt':
      trial.poll.versions[1].record.savedAt = 'uncaptured-save';
      break;
    case 'different-body':
      trial.poll.versions[1].record.body.nested = { value: 'uncaptured' };
      break;
    case 'no-direct-observation':
      trial.poll = poll([before]);
      break;
    case 'wrong-observed-version':
      trial.poll.versions[1].record.version = 3;
      break;
    case 'wrong-base':
      trial.puts[0].postData = (trial.puts[0].postData ?? '').replace(
        '"baseVersion":1',
        '"baseVersion":0',
      );
      trial.contextWrites = context(trial.puts);
      break;
    case 'keepalive-only':
      trial.puts[0].keepalive = true;
      // The existing keepalive class is separate and still valid.
      expect(classifyUnloadDelivery(trial).class).toBe('delivered-observed');
      return;
    case 'missing-timing':
      expect(
        classifyUnloadDelivery({ ...trial, timing: undefined }).class,
      ).toBe('unattributable');
      return;
    case 'missing-dispatch-time':
      expect(
        classifyUnloadDelivery({
          ...trial,
          puts: [{ ...trial.puts[0], sinceEditMs: undefined }],
        }).class,
      ).toBe('unattributable');
      return;
    case 'invalid-dispatch-time':
      trial.puts[0].sinceEditMs = Number.NaN;
      break;
    case 'identical-competitor':
      trial.puts.push({ ...trial.puts[0], keepalive: true });
      trial.contextWrites = context(trial.puts);
      break;
    case 'missing-context-receipt':
      trial.contextWrites = [];
      break;
    case 'failed-poll':
      trial.poll.errors.push({ elapsedMs: 100, message: 'timeout' });
      break;
    case 'unavailable-capture':
      trial.captureAvailable = false;
      break;
  }
  expect(classifyUnloadDelivery(trial).class).toBe('unattributable');
});

test('ordinary save transient receipt cannot absorb a later lost edit', () => {
  expect(
    classifyUnloadDelivery({ ...ordinaryInput(), valuesPresent: false }).class,
  ).toBe('undelivered');
});

/** The closing page's flush is cut off; the page after the reload saves. */
function sentAgainInput() {
  const again = {
    ...put(1),
    documentOriginMs: 5000,
    sinceEditMs: 6000,
    sincePagehideMs: 4000,
  };
  return { ...ordinaryInput(), puts: [again], contextWrites: context([again]) };
}

test('a value that only the reloaded page saved is undelivered', () => {
  const trial = sentAgainInput();
  expect(classifyUnloadDelivery(trial)).toMatchObject({
    class: 'undelivered',
    reason: expect.stringContaining('no save of the closing page'),
  });
  // The closing page tried, and the server took the other save.
  const flush = { ...put(1, true), documentOriginMs: 500 };
  flush.postData = (flush.postData ?? '').replace('save-1', 'cut-off');
  expect(
    classifyUnloadDelivery({ ...trial, puts: [flush, ...trial.puts] }).class,
  ).toBe('undelivered');
});

const OUTCOME = { matchId: 'match', turnCount: 1 };

/** A battle result, saved by the closing page before its ordinary save. */
function judged(
  trial: number,
  stored: readonly unknown[] = [OUTCOME],
): IJudgedTrial {
  const flush = { ...put(1, true), documentOriginMs: 500 };
  return {
    trial,
    measured: true,
    offsetMs: 40,
    app: {
      timing: {
        offsetMs: 40,
        expectedDate: 'day-2',
        expectedMatchId: 'match',
        editEpochMs: 1000,
        reloadCallMs: 40,
        pagehideMs: 45,
        queued: OUTCOME,
      },
      after: {
        ...record(1),
        body: { currentDate: 'day-2', pendingBattleOutcomes: stored },
      },
      puts: [flush],
      delivery: { class: 'delivered-observed', reason: 'seen' },
      finalSaveState: 'saved',
    },
    control: {
      timing: {
        offsetMs: 40,
        expectedDate: null,
        expectedMatchId: null,
        editEpochMs: 1000,
        reloadCallMs: 40,
        pagehideMs: 45,
      },
      delivered: false,
    },
  };
}

function sweepWith(...changed: IJudgedTrial[]) {
  const trials = Array.from(
    { length: 100 },
    (_, index) => changed[index] ?? judged(index + 1),
  );
  return { trials, configured: 100, invalid: [] as string[] };
}

test('a sweep whose values all arrive passes', () => {
  expect(judgeSweep(sweepWith())).toMatchObject({
    verdict: 'PASS',
    failures: [],
    counts: { measured: 100, valuesLost: 0, controlLost: 100 },
    moments: { 'before-the-save': 100 },
  });
});

test.each([
  ['is lost', [], 'missing'],
  ['is stored twice', [OUTCOME, OUTCOME], 'twice'],
  ['has changed', [{ ...OUTCOME, turnCount: 2 }], 'changed'],
])('a sweep fails when one value %s', (_what, stored, content) => {
  const bad = judged(1, stored);
  expect(finalContent(bad.app)).toBe(content);
  const result = judgeSweep(sweepWith(bad));
  expect(result).toMatchObject({ verdict: 'FAIL', counts: { valuesLost: 1 } });
  expect(result.failures).toEqual([expect.stringContaining('trial 1:')]);
});

test('a value lost in a warm-up trial or a run that proves nothing is lost', () => {
  const sweep = sweepWith({ ...judged(1, []), measured: false });
  const result = judgeSweep({ ...sweep, invalid: ['stopped'] });
  expect(result.verdict).toBe('FAIL');
  expect(result.failures[0]).toContain('trial 1:');
});

test('a date that is not on the server is lost', () => {
  const { app } = judged(1);
  const timing = { ...app.timing, expectedMatchId: null, queued: undefined };
  const { puts } = app;
  expect(finalContent({ timing, puts, after: record(1) })).toBe('kept');
  expect(finalContent({ timing, puts, after: before })).toBe('missing');
});

test('an old record is compared with what its pages sent', () => {
  const { app } = judged(1);
  const timing = { ...app.timing, queued: undefined };
  const sent = put(1, true);
  sent.postData = JSON.stringify({
    baseVersion: 1,
    envelope: { savedAt: 'x', body: { pendingBattleOutcomes: [OUTCOME] } },
  });
  expect(finalContent({ ...app, timing, puts: [sent] })).toBe('kept');
  expect(
    finalContent({
      timing,
      puts: [sent],
      after: judged(1, [{ ...OUTCOME, turnCount: 2 }]).app.after,
    }),
  ).toBe('changed');
});

test.each(['undelivered', 'unattributable'] as const)(
  'a sweep fails on one %s trial even though its value is there',
  (deliveryClass) => {
    const trial = judged(1);
    const delivery = { class: deliveryClass, reason: 'why' };
    const result = judgeSweep(
      sweepWith({ ...trial, app: { ...trial.app, delivery } }),
    );
    expect(result.verdict).toBe('FAIL');
    expect(result.failures).toEqual([`trial 1: ${deliveryClass}: why`]);
  },
);

test.each([
  ['conflict', true, 'a question about a conflict'],
  ['conflict', false, 'a question about a conflict'],
  ['unsettled', true, 'never finished saving'],
  ['unsettled', false, 'never finished saving'],
] as const)(
  'a sweep fails when a page ends in %s (measured: %s) with its value stored',
  (finalSaveState, measured, reason) => {
    const trial = judged(1);
    const app = { ...trial.app, finalSaveState };
    const sweep = sweepWith({ ...trial, measured, app });
    const result = judgeSweep({
      ...sweep,
      trials: [...sweep.trials, judged(101)],
    });
    expect(result).toMatchObject({
      verdict: 'FAIL',
      failures: [expect.stringContaining(reason)],
      counts: { valuesLost: 0, finalSaveStates: { [finalSaveState]: 1 } },
    });
  },
);

test('a record from before the save state was noted is judged without it', () => {
  const trial = judged(1);
  const app = { ...trial.app, finalSaveState: undefined };
  expect(judgeSweep(sweepWith({ ...trial, app }))).toMatchObject({
    verdict: 'PASS',
    counts: { finalSaveStates: { 'not recorded': 1, saved: 99 } },
  });
});

test('pages that close late are reported and do not fail the sweep', () => {
  const sweep = sweepWith();
  const trials = sweep.trials.map((trial) => ({
    ...trial,
    app: { ...trial.app, timing: { ...trial.app.timing, pagehideMs: 1840 } },
  }));
  expect(judgeSweep({ ...sweep, trials })).toMatchObject({
    verdict: 'PASS',
    closedLateMs: { app: { least: 1800, median: 1800, most: 1800 } },
  });
});

test('a sweep that could not have shown the fault proves nothing', () => {
  const sweep = sweepWith();
  const verdict = (
    trials: readonly IJudgedTrial[],
    invalid: readonly string[] = [],
  ) => judgeSweep({ ...sweep, trials, invalid }).verdict;
  const controlKeeps = (kept: number) =>
    sweep.trials.map((trial, index) => ({
      ...trial,
      control: { ...trial.control, delivered: index < kept },
    }));
  expect(verdict(controlKeeps(50))).toBe('PASS');
  expect(verdict(controlKeeps(51))).toBe('PROVES NOTHING');
  expect(verdict(sweep.trials.slice(1))).toBe('PROVES NOTHING');
  expect(verdict([])).toBe('PROVES NOTHING');
  expect(verdict(sweep.trials, ['no worker'])).toBe('PROVES NOTHING');
  // The page had already begun, or finished, its ordinary save.
  const closedAfterItsSave = sweep.trials.map((trial) => ({
    ...trial,
    app: { ...trial.app, puts: [{ ...put(1), documentOriginMs: 500 }] },
  }));
  const closedBefore = (pages: number) => [
    ...sweep.trials.slice(0, pages),
    ...closedAfterItsSave.slice(pages),
  ];
  expect(verdict(closedBefore(50))).toBe('PASS');
  expect(verdict(closedBefore(49))).toBe('PROVES NOTHING');
});
