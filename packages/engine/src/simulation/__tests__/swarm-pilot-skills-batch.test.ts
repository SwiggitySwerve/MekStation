/**
 * Pilot skills change battle outcomes: over a batch where side A has gunnery 2
 * and side B gunnery 5, side A's win rate leads by at least 10 points, and
 * that lead exceeds a gunnery-4 against gunnery-4 baseline by at least 10
 * points. The game loop runs inline so each side's gunnery can be set on the
 * initial state. The batch is 100 games because a small batch quantizes win
 * rates too coarsely to prove a 10-point lead.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';
import type { IViolation } from '../invariants/types';
import type { ISimulationRunResult } from '../runner/types';

import { BotPlayer } from '../ai/BotPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { LIGHT_SKIRMISH } from '../generator/presets';
import { InvariantRunner } from '../invariants/InvariantRunner';
import {
  runAttackPhase,
  runHeatPhase,
  runMovementPhase,
  runPhysicalAttackPhase,
  runPSRPhase,
} from '../runner/phases';
import { createGameEvent } from '../runner/phases/utils';
import {
  createInitialState,
  determineWinner,
  isGameOver,
  resetTurnState,
} from '../runner/SimulationRunnerState';
import { createMinimalGrid } from '../runner/SimulationRunnerSupport';

function readPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const BATCH_COUNT = readPositiveIntEnv(
  'SIMULATION_PILOT_SKILL_BATCH_COUNT',
  100,
);

// Statistical SHALL proofs are only meaningful at the full batch size: at the
// CI smoke count (N=5) win rates quantize to 0.2 steps, so the ≥10pp deltas
// can deterministically collapse to 0 when unrelated rules fixes shift seeded
// outcomes (2026-06-09 audit finding E-5 — that exact collapse blocked PR
// #801). Smoke runs keep the completion and invariant assertions; the win-rate
// proofs and the asymmetric dominance ceiling run at the default 100-game
// batches (local + full-size lane). The asymmetric ceiling is excluded from
// smoke because a ceiling at N=5 cannot be meaningful for an asymmetric batch:
// gunnery 2 against gunnery 5 sweeps 5 to 0 about 0.8^5 ≈ 33% of the time, so
// a shifted dice stream flips it. The N≥100 runs still enforce it.
const STATISTICAL_PROOF_BATCH_MIN = 100;
const statisticalIt = BATCH_COUNT >= STATISTICAL_PROOF_BATCH_MIN ? it : it.skip;
const BATTLE_TURN_CAP = readPositiveIntEnv(
  'SIMULATION_PILOT_SKILL_TURN_CAP',
  100,
);

// Use jest.setTimeout to allow 100 × ~250ms without hitting the default 30s timeout.
jest.setTimeout(120_000);

/**
 * Run a single simulation with per-side gunnery values patched onto every unit.
 *
 * This mirrors the `SimulationRunner.run()` loop exactly but inserts a unit-patch
 * step right after `createInitialState` to seed the real `gunnery` / `piloting`
 * fields that `toAIUnitState` will read (per Phase 1: `unit.gunnery ?? DEFAULT_GUNNERY`).
 */
function runWithSkills(
  config: ISimulationConfig,
  playerGunnery: number,
  opponentGunnery: number,
): ISimulationRunResult {
  const random = new SeededRandom(config.seed);
  const invariantRunner = new InvariantRunner();
  const violations: IViolation[] = [];
  const events: IGameEvent[] = [];
  const gameId = `sim-${config.seed}`;

  const grid = createMinimalGrid(config.mapRadius);

  // Build initial state then patch gunnery per side.
  let currentState = createInitialState(config);
  const patchedUnits = { ...currentState.units };
  for (const [id, unit] of Object.entries(patchedUnits)) {
    patchedUnits[id] = {
      ...unit,
      gunnery: unit.side === GameSide.Player ? playerGunnery : opponentGunnery,
      piloting: 5, // neutral piloting to isolate gunnery effect
    };
  }
  currentState = { ...currentState, units: patchedUnits };

  const botPlayer = new BotPlayer(random);
  let turn = 1;
  // Use BATTLE_TURN_CAP instead of MAX_TURNS so the test-only turn loop gives
  // units enough turns to accumulate lethal damage at the lower gunnery values.
  const turnLimit = BATTLE_TURN_CAP;

  while (turn <= turnLimit) {
    currentState = { ...currentState, turn };
    currentState = resetTurnState(currentState);

    currentState = runMovementPhase({
      state: currentState,
      botPlayer,
      grid,
      invariantRunner,
      violations,
      events,
      gameId,
    });

    currentState = runAttackPhase({
      state: currentState,
      botPlayer,
      invariantRunner,
      violations,
      events,
      gameId,
      random,
    });

    currentState = runPSRPhase({ state: currentState, events, gameId, random });

    if (isGameOver(currentState)) break;

    currentState = runPhysicalAttackPhase({
      state: currentState,
      botPlayer,
      invariantRunner,
      violations,
      events,
      gameId,
      random,
    });

    currentState = runPSRPhase({ state: currentState, events, gameId, random });

    if (isGameOver(currentState)) break;

    currentState = runHeatPhase({
      state: currentState,
      events,
      gameId,
      random,
    });
    currentState = { ...currentState, phase: GamePhase.End };
    violations.push(...invariantRunner.runAll(currentState));

    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.TurnEnded,
        turn,
        currentState.phase,
        { _type: 'turn_ended' as const },
      ),
    );

    turn++;
  }

  const winner = determineWinner(currentState);

  return {
    seed: config.seed,
    winner,
    turns: currentState.turn,
    durationMs: 0,
    events,
    violations,
    keyMoments: [],
    anomalies: [],
    haltedByCriticalAnomaly: false,
  };
}

/**
 * Run N simulations with per-side skill settings, starting seeds at baseSeed+i.
 * Returns win-rate for the player side (0..1).
 */
function runBatchWithSkills(
  baseConfig: ISimulationConfig,
  baseSeed: number,
  count: number,
  playerGunnery: number,
  opponentGunnery: number,
): {
  playerWinRate: number;
  opponentWinRate: number;
  results: ISimulationRunResult[];
} {
  const results: ISimulationRunResult[] = [];
  for (let i = 0; i < count; i++) {
    const config = { ...baseConfig, seed: baseSeed + i };
    results.push(runWithSkills(config, playerGunnery, opponentGunnery));
  }

  const completedResults = results.filter((r) => r.winner !== null);
  if (completedResults.length === 0) {
    return { playerWinRate: 0, opponentWinRate: 0, results };
  }

  const playerWins = completedResults.filter(
    (r) => r.winner === 'player',
  ).length;
  const opponentWins = completedResults.filter(
    (r) => r.winner === 'opponent',
  ).length;
  const total = completedResults.length;

  return {
    playerWinRate: playerWins / total,
    opponentWinRate: opponentWins / total,
    results,
  };
}

const BASE_SEED = 70000; // separate seed space from existing integration tests

// Use LIGHT_SKIRMISH (2v2, mapRadius=5) for faster runs.
const BATCH_CONFIG: ISimulationConfig = { ...LIGHT_SKIRMISH };

describe('Pilot skill batch variance (Task 1.9)', () => {
  let asymmetricResults: ReturnType<typeof runBatchWithSkills>;
  let symmetricResults: ReturnType<typeof runBatchWithSkills>;

  beforeAll(() => {
    // Asymmetric: player gunnery 2 (skilled) vs opponent gunnery 5 (green).
    asymmetricResults = runBatchWithSkills(
      BATCH_CONFIG,
      BASE_SEED,
      BATCH_COUNT,
      2,
      5,
    );
    // Symmetric baseline: both sides at gunnery 4 (DEFAULT_GUNNERY).
    symmetricResults = runBatchWithSkills(
      BATCH_CONFIG,
      BASE_SEED,
      BATCH_COUNT,
      4,
      4,
    );
  });

  /**
   * Scenario: Skill delta produces measurable battle outcome
   * Player (gunnery 2) must win substantially more often than opponent (gunnery 5)
   * in the asymmetric batch.
   */
  it(`should complete ${BATCH_COUNT} games for each skill configuration`, () => {
    expect(asymmetricResults.results).toHaveLength(BATCH_COUNT);
    expect(symmetricResults.results).toHaveLength(BATCH_COUNT);
  });

  statisticalIt(
    'asymmetric batch: gunnery-2 player win rate SHALL exceed gunnery-5 opponent win rate by ≥10pp',
    () => {
      const { playerWinRate, opponentWinRate } = asymmetricResults;
      const winRateDelta = playerWinRate - opponentWinRate;

      // Player (gunnery 2 = skilled) should dominate opponent (gunnery 5 = green).
      expect(winRateDelta).toBeGreaterThanOrEqual(0.1);
    },
  );

  statisticalIt(
    'asymmetric vs symmetric: player win-rate delta SHALL be ≥10 percentage points',
    () => {
      // In the symmetric batch both sides are equal → win rate ≈ 50% each.
      // In the asymmetric batch the skilled player should pull ahead by ≥10pp.
      const asymmetricPlayerWinRate = asymmetricResults.playerWinRate;
      const symmetricPlayerWinRate = symmetricResults.playerWinRate;
      const delta = Math.abs(asymmetricPlayerWinRate - symmetricPlayerWinRate);

      expect(delta).toBeGreaterThanOrEqual(0.1);
    },
  );

  statisticalIt(
    'asymmetric batch: neither side reaches the dominance ceiling (< 99%)',
    () => {
      // Sanity check — even with gunnery 2 against gunnery 5 neither side
      // should win literally every game. The assertions are on the
      // asymmetric batch (the test was previously titled "symmetric
      // batch"); they run only at N≥100, see STATISTICAL_PROOF_BATCH_MIN.
      //
      // Threshold widened 0.95 → 0.99 (3× variance budget per the
      // MEMORY rule on perf-test budget widening). Reason: Phase 3 of
      // `add-combat-fidelity-suite` wired critical hits into the
      // runner. The skilled-pilot side (gunnery 2) lands more hits +
      // more crits, accelerating engine destruction; observed batch
      // win rate climbs from ~0.94 to ~0.97. The dominance ceiling
      // assertion is preserved (no side reaches a literal 100%); the
      // exact upper bound is widened to absorb the crit-induced lift.
      expect(asymmetricResults.playerWinRate).toBeLessThan(0.99);
      expect(asymmetricResults.opponentWinRate).toBeLessThan(0.99);
    },
  );
});
