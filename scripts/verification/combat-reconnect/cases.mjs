// Expected outcomes for the combat reconnect design models.
// @spec openspec/specs/multiplayer-server/spec.md
// @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md
// Reproduced with tla@0.0.22 and one worker. In the original audit's
// observations.json, branch-identity, branch-existing and branch-always
// correspond to generation, generation-never-reset and generation-always-reset.
// The keep-stale, recommit and premature controls extend that experiment.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function readModel(name) {
  return readFileSync(
    new URL('./models/' + name + '.tla.ts.txt', import.meta.url),
    'utf8',
  ).replaceAll('\r\n', '\n');
}

export function replaceOnce(source, before, after) {
  assert.equal(
    source.split(before).length,
    2,
    'Expected one occurrence of ' + before,
  );
  return source.replace(before, after);
}

const generation = readModel('generation');
const settlement = readModel('settlement');
const committedRetry = readModel('committed-retry');
const rebuiltPublication = readModel('rebuilt-publication');
const dropOnError = replaceOnce(
  committedRetry,
  'retainCommitted = true',
  'retainCommitted = false',
);
const resetGuard = 'if (appliedGeneration !== serverGeneration)';
const stamp = replaceOnce(
  settlement,
  'useReplayStamp = false',
  'useReplayStamp = true',
);
const answer = replaceOnce(
  settlement,
  'answerDuplicate = false',
  'answerDuplicate = true',
);
const visibleOnly = (source) => replaceOnce(source, " | 'filteredReply'", '');
const unfair = replaceOnce(
  answer,
  '/** @fair */\nexport function serve()',
  'export function serve()',
);

const generationProps = {
  invariants: ['noStaleRetry', 'keepCurrentOrder', 'mirrorIsCurrent'],
  properties: [],
};
const settlementProps = {
  invariants: ['once', 'noEarlyClear'],
  properties: ['settles'],
};
const committedRetryProps = {
  invariants: ['once', 'noUnmirroredTail', 'ackMeansMirrored'],
  properties: ['clientIdle', 'hostCatchesUp'],
};
const rebuiltPublicationProps = {
  invariants: ['once', 'noOvertake', 'publishVerified'],
  properties: ['advances'],
};

// status: success | invariant-violation | liveness-violation.
// trace: exact action sequence for a safety counterexample.
// endState: formatted values the last trace state must hold.
export const cases = [
  {
    id: 'generation',
    note: 'Compare applied and server generation on rejoin.',
    source: generation,
    ...generationProps,
    status: 'success',
    distinct: 22,
  },
  {
    id: 'generation-never-reset',
    note: 'Weak: a forced replay without a marker keeps the old history.',
    source: replaceOnce(generation, resetGuard, 'if (false)'),
    ...generationProps,
    status: 'invariant-violation',
    violation: 'mirrorIsCurrent',
    distinct: 21,
    trace: ['initial', 'disconnect', 'rewind', 'rejoin', 'replayEnd'],
    endState: { issuedOn: '-1' },
  },
  {
    id: 'generation-keep-stale',
    note: 'Update the mirror but retry a command from the old history.',
    source: replaceOnce(
      generation,
      'pending = false;\n    appliedGeneration',
      'appliedGeneration',
    ),
    ...generationProps,
    status: 'invariant-violation',
    violation: 'noStaleRetry',
    distinct: 22,
    trace: ['initial', 'issue', 'disconnect', 'rewind', 'rejoin', 'replayEnd'],
    endState: { issuedOn: '0', appliedGeneration: '1', retried: 'TRUE' },
  },
  {
    id: 'generation-always-reset',
    note: 'Weak: mark every forced replay, dropping a valid new order.',
    source: replaceOnce(generation, resetGuard, 'if (serverGeneration === 1)'),
    ...generationProps,
    status: 'invariant-violation',
    violation: 'keepCurrentOrder',
    distinct: 22,
    trace: ['initial', 'rewind', 'issue', 'disconnect', 'rejoin', 'replayEnd'],
  },
  {
    id: 'settlement-unpublished',
    note: 'Weak: resume only unpublished events.',
    source: settlement,
    ...settlementProps,
    status: 'liveness-violation',
    violation: 'settles',
    distinct: 20,
    endState: { pending: 'TRUE', ready: 'TRUE' },
  },
  {
    id: 'settlement-unpublished-visible',
    note: 'Weak, visible receipts only: a lost reply still never settles.',
    source: visibleOnly(settlement),
    ...settlementProps,
    status: 'liveness-violation',
    violation: 'settles',
    distinct: 14,
    endState: { pending: 'TRUE', ready: 'TRUE', loss: '"lostReply"' },
  },
  {
    id: 'settlement-stamp',
    note: 'Weak: settle on a visible stamp; a filtered receipt never settles.',
    source: stamp,
    ...settlementProps,
    status: 'liveness-violation',
    violation: 'settles',
    distinct: 18,
    endState: { pending: 'TRUE', ready: 'TRUE', loss: '"filteredReply"' },
  },
  {
    id: 'settlement-stamp-visible',
    note: 'Stamp settlement passes only when every receipt is visible.',
    source: visibleOnly(stamp),
    ...settlementProps,
    status: 'success',
    distinct: 12,
  },
  {
    id: 'settlement-answer',
    note: 'Explicitly answer a verified duplicate.',
    source: answer,
    ...settlementProps,
    status: 'success',
    distinct: 20,
  },
  {
    id: 'settlement-recommit',
    note: 'Apply an order twice while answering a lost reply.',
    source: replaceOnce(
      answer,
      '} else if (answerDuplicate) {',
      '} else if (answerDuplicate) {\n    commits = 2;',
    ),
    ...settlementProps,
    status: 'invariant-violation',
    violation: 'once',
    distinct: 14,
    trace: ['initial', 'replay', 'finishReplay', 'serve'],
    endState: { loss: '"lostReply"', commits: '2' },
  },
  {
    id: 'settlement-premature',
    note: 'Clear an order on replay even when its write never arrived.',
    source: replaceOnce(
      stamp,
      "if (useReplayStamp && kind === 'lostReply')",
      'if (useReplayStamp)',
    ),
    ...settlementProps,
    status: 'invariant-violation',
    violation: 'noEarlyClear',
    distinct: 2,
    trace: ['initial', 'replay'],
    endState: { loss: '"lostWrite"', pending: 'FALSE', commits: '0' },
  },
  {
    id: 'settlement-answer-unfair',
    note: 'Fairness control: without eventual service the answer never comes.',
    source: unfair,
    ...settlementProps,
    status: 'liveness-violation',
    violation: 'settles',
    distinct: 20,
    endState: { pending: 'TRUE', ready: 'TRUE' },
  },
  {
    id: 'committed-retry',
    note: 'Keep a confirmed-commit order and resend it on heartbeat.',
    source: committedRetry,
    ...committedRetryProps,
    status: 'success',
    distinct: 36,
  },
  {
    id: 'committed-retry-drop',
    note: 'Weak: drop the order on any error; the live host never catches up.',
    source: dropOnError,
    ...committedRetryProps,
    status: 'liveness-violation',
    violation: 'hostCatchesUp',
    distinct: 24,
    endState: {
      mirror: '"up"',
      pending: 'FALSE',
      commits: '1',
      acked: 'FALSE',
      mirrored: 'FALSE',
      advanced: 'FALSE',
    },
  },
  {
    id: 'committed-retry-drop-idle-only',
    note: 'Weak check: pending alone calls the dropped order settled.',
    source: replaceOnce(
      dropOnError,
      '/** @eventually */\nexport const hostCatchesUp = () =>\n  mirrored && advanced && acked && commits === 1 && !pending;\n',
      '',
    ),
    invariants: committedRetryProps.invariants,
    properties: ['clientIdle'],
    status: 'success',
    distinct: 24,
  },
  {
    id: 'committed-retry-redecide',
    note: 'Decide a retried order again instead of verifying its receipt.',
    source: replaceOnce(
      committedRetry,
      'if (commits === 0) commits = 1;',
      'if (commits < 2) commits = commits + 1;',
    ),
    ...committedRetryProps,
    status: 'invariant-violation',
    violation: 'once',
    distinct: 16,
    trace: ['initial', 'serve', 'heartbeat', 'serve'],
    endState: { mirror: '"down"', commits: '2', pending: 'TRUE' },
  },
  {
    id: 'committed-retry-store-replay',
    note: 'Replay the store to an observer during the outage.',
    source: replaceOnce(
      committedRetry,
      'replayFromStore = false',
      'replayFromStore = true',
    ),
    ...committedRetryProps,
    status: 'invariant-violation',
    violation: 'noUnmirroredTail',
    distinct: 8,
    trace: ['initial', 'serve', 'observerJoin'],
    endState: { mirror: '"down"', commits: '1', mirrored: 'FALSE' },
  },
  {
    id: 'rebuilt-publication',
    note: 'Publish the verified rebuild and then admit the next order.',
    source: rebuiltPublication,
    ...rebuiltPublicationProps,
    status: 'success',
    distinct: 42,
  },
  {
    id: 'rebuilt-stuck',
    note: 'Leave the marker set after resuming publication.',
    source: replaceOnce(
      rebuiltPublication,
      'releaseOnVerify = true',
      'releaseOnVerify = false',
    ),
    ...rebuiltPublicationProps,
    status: 'liveness-violation',
    violation: 'advances',
    distinct: 36,
    endState: {
      service: '"up"',
      marker: 'TRUE',
      verified: 'TRUE',
      published: 'TRUE',
      decided: 'FALSE',
    },
  },
  {
    id: 'rebuilt-early',
    note: 'Release the marker before the rebuilt batch is published.',
    source: replaceOnce(
      rebuiltPublication,
      'clearEarly = false',
      'clearEarly = true',
    ),
    ...rebuiltPublicationProps,
    status: 'invariant-violation',
    violation: 'noOvertake',
    distinct: 17,
    trace: ['initial', 'recover', 'order', 'serve'],
    endState: { marker: 'FALSE', decided: 'TRUE', published: 'FALSE' },
  },
  {
    id: 'rebuilt-twice',
    note: 'Apply the committed batch a second time on the next request.',
    source: replaceOnce(
      rebuiltPublication,
      'verified = true;',
      'folds = folds + 1;\n    verified = true;',
    ),
    ...rebuiltPublicationProps,
    status: 'invariant-violation',
    violation: 'once',
    distinct: 14,
    trace: ['initial', 'recover', 'request', 'serve'],
    endState: { folds: '2' },
  },
  {
    id: 'rebuilt-unverified',
    note: 'Publish without rechecking the receipt.',
    source: replaceOnce(
      rebuiltPublication,
      'verified = true;',
      'verified = false;',
    ),
    ...rebuiltPublicationProps,
    status: 'invariant-violation',
    violation: 'publishVerified',
    distinct: 14,
    trace: ['initial', 'recover', 'request', 'serve'],
    endState: { verified: 'FALSE', published: 'TRUE' },
  },
  {
    id: 'rebuilt-unfair',
    note: 'Remove the assumption that the queue is served.',
    source: replaceOnce(
      rebuiltPublication,
      '/** @fair */\nexport function serve()',
      'export function serve()',
    ),
    ...rebuiltPublicationProps,
    status: 'liveness-violation',
    violation: 'advances',
    distinct: 42,
    endState: { service: '"up"', queued: '"order"', decided: 'FALSE' },
  },
];
