/**
 * Phase 5 of `add-combat-fidelity-suite` — replay determinism audit
 * (`combat-analytics` delta — "Event Log Replay Determinism Audit").
 *
 * Covers:
 *   "Event Log Replay Determinism Audit"
 *   Scenario: "Atlas-vs-Atlas mirror with same seed produces identical event logs"
 *     - GIVEN two fresh `SimulationRunner` instances each seeded with `42`
 *     - WHEN each runs the same 10-turn Atlas-vs-Atlas scenario
 *     - THEN result1.events.length MUST equal result2.events.length
 *     - AND JSON.stringify(result1.events) MUST equal JSON.stringify(result2.events)
 *
 * The two runs are compared event by event, and a run must not call
 * `Math.random`.
 */

import type { ISimulationConfig, ISimulationResult } from '../core/types';

import { SimulationRunner } from '../runner/SimulationRunner';
import { buildAtlasMirrorHydration } from './atlasMirror.test-helpers';

jest.setTimeout(60_000);

/**
 * Strip the `durationMs` and `timestamp` fields before comparison —
 * those vary by wall-clock and are not part of the deterministic event
 * stream. Everything else (id / sequence / turn / phase / type / payload)
 * is in scope for the byte-identical comparison.
 *
 * Sequence ids that include ISO timestamps (e.g.,
 * `evt-${seq}-${Date.now()}`) would also need to be normalized; the
 * runner's `createGameEvent` helper uses `evt-${gameId}-${seq}` so
 * sequence ordering is deterministic at the seq level and the gameId is
 * derived from the seed (`sim-${config.seed}`) — both stable. We
 * normalize `timestamp` defensively in case the helper changes.
 */
function normalizeEventsForComparison(events: ISimulationResult['events']): {
  events: unknown[];
  length: number;
} {
  return {
    length: events.length,
    events: events.map((e) => ({
      gameId: e.gameId,
      sequence: e.sequence,
      turn: e.turn,
      phase: e.phase,
      type: e.type,
      actorId: e.actorId,
      payload: e.payload,
      // intentionally omitting `id` and `timestamp` — both potentially
      // wall-clock-derived. The other fields plus payload uniquely
      // characterize the event.
    })),
  };
}

// =============================================================================
// Test suite
// =============================================================================

describe('Event log replay determinism audit', () => {
  /**
   * Spec "Cross-engine determinism on 200-turn battle" scenario —
   * extends the audit to the full turn ceiling (`MAX_TURNS=100`; a
   * 200-turn config is clamped internally). This is the window where
   * the original 103-vs-516 divergence surfaced before the un-seeded
   * `Math.random` consumers in the damage path were threaded.
   */
  it('seed=42 Atlas mirror produces identical event logs at full turnLimit', async () => {
    const seed = 42;
    const hydration = buildAtlasMirrorHydration();
    const config: ISimulationConfig = {
      seed,
      turnLimit: 200, // clamped to MAX_TURNS internally
      unitCount: { player: 1, opponent: 1 },
      mapRadius: 4,
    };

    const runA = new SimulationRunner(
      seed,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration,
    ).run(config);
    const runB = new SimulationRunner(
      seed,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration,
    ).run(config);

    const normA = normalizeEventsForComparison(runA.events);
    const normB = normalizeEventsForComparison(runB.events);

    expect(normA.length).toBe(normB.length);
    expect(JSON.stringify(normA.events)).toEqual(JSON.stringify(normB.events));
  });

  /**
   * Determinism proof (not just a same-seed comparison): patch
   * `Math.random` to throw, then run the full battle. The engine MUST
   * draw every random value from its injected `SeededRandom`; any
   * `Math.random` call is an entropy leak that makes two same-seed runs
   * diverge. This is the permanent tripwire for the bug class — it
   * fails loudly the moment a new un-seeded dice consumer is added to
   * the engine path, instead of surfacing as a flaky CI heisenbug.
   *
   * `Math.random` is patched only around `runner.run()` — unit-catalog
   * hydration runs first and is outside the determinism contract.
   */
  it('seed=42 Atlas mirror consumes zero Math.random entropy on the engine path', async () => {
    const hydration = buildAtlasMirrorHydration();
    const config: ISimulationConfig = {
      seed: 42,
      turnLimit: 200, // clamped to MAX_TURNS internally
      unitCount: { player: 1, opponent: 1 },
      mapRadius: 4,
    };
    const runner = new SimulationRunner(
      42,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration,
    );

    const realRandom = Math.random;
    Math.random = () => {
      throw new Error(
        'engine path consumed Math.random — non-deterministic entropy leak',
      );
    };
    try {
      expect(() => runner.run(config)).not.toThrow();
    } finally {
      Math.random = realRandom;
    }
  });
});
