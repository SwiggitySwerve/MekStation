/**
 * Row 2.1.7, D-8: an old unstamped (v1) log must still replay exactly.
 *
 * `__fixtures__/v1ReplaySnapshot.f1941dee7.json` was captured on origin/main
 * f1941dee7, before the reader gate, by folding the committed deep-swamp
 * capture (80 real production events) through the replay viewer's fold at
 * every index. This test compares against that capture; it does not
 * re-derive the expectation.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import {
  isReplayLogAboveReaderMax,
  LEGACY_REPLAY_FIDELITY_VERSION,
  readLogReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import snapshot from './__fixtures__/v1ReplaySnapshot.f1941dee7.json';

const sha256 = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Write `value` with its fields in the order `saved` has them. The stored
 * digests hash JSON text, and the order of an object's fields is not part of
 * the state. A field that `saved` lacks goes last, so its digest still differs.
 */
function inSavedOrder(value: unknown, saved: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return value;
  const order = Object.keys(saved ?? {});
  const rank = (key: string) =>
    order.includes(key) ? order.indexOf(key) : order.length;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([key, field]) => [
        key,
        inSavedOrder(field, (saved as Record<string, unknown>)?.[key]),
      ]),
  );
}

function deepSwampLog(): IGameEvent[] {
  return readFileSync(
    path.join(
      process.cwd(),
      'packages/engine/src/lib/events/replay/__fixtures__/legacy-psr-unfixed/deep-swamp-continuation.ndjson',
    ),
    'utf8',
  )
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as IGameEvent);
}

describe('v1 (unstamped) replay is unchanged by the reader gate (D-8)', () => {
  const log = deepSwampLog();

  it('replays the same input the snapshot was captured from', () => {
    expect(snapshot.capturedOn).toBe(
      'f1941dee79fc4a60eb7954b751470de5047b10d9',
    );
    expect(log).toHaveLength(snapshot.deepSwamp.eventCount);
    expect(sha256(log)).toBe(snapshot.deepSwamp.logDigest);
  });

  it('passes every gate as version 1, including a stale page with no reader max', () => {
    expect(readLogReplayFidelityVersion(log)).toBe(1);
    expect(isReplayLogAboveReaderMax(log, LEGACY_REPLAY_FIDELITY_VERSION)).toBe(
      false,
    );
  });

  it('folds to the origin/main state at every index', () => {
    const digests = log.map((_, index) =>
      sha256(
        inSavedOrder(
          deriveReplayState('v1-snapshot', log, index),
          snapshot.deepSwamp.finalState,
        ),
      ),
    );
    expect(digests).toEqual(snapshot.deepSwamp.perIndexStateDigests);
  });

  it('folds to a final state deep-equal to the origin/main snapshot', () => {
    const final = deriveReplayState('v1-snapshot', log, log.length - 1);
    expect(JSON.parse(JSON.stringify(final))).toEqual(
      snapshot.deepSwamp.finalState,
    );
  });
});
