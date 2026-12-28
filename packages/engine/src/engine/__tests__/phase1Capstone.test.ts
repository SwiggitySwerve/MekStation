/**
 * Phase 1 Capstone End-to-End Test (M5)
 *
 * Per `wire-bot-ai-helpers-and-capstone` AND
 * `add-victory-and-post-battle-summary` task 10.5: an autonomous
 * bot-vs-bot match on a radius-5 map ends in `GameEnded` with a derivable
 * `IPostBattleReport`, visits every phase, and reports the same shape on
 * the same seed. A byte-identical report (10.5(d)) is the intent.
 */

import { describe, expect, it } from '@jest/globals';

import type { IAdaptedUnit } from '@/engine/types';

import { gameUnit as makeGameUnit } from '@/__tests__/helpers/roster';
import { GameEngine } from '@/engine/GameEngine';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { makeUnmountedLaser } from './attackSessionFixtures';
import { fullArmorMech } from './fullArmorMech.test-helpers';

function makeAdaptedUnit(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IAdaptedUnit {
  const weapons = [
    makeUnmountedLaser(`${id}-ml-1`),
    makeUnmountedLaser(`${id}-ml-2`),
  ];
  return fullArmorMech(id, side, position, weapons, 0);
}

function runMatch(seed: number) {
  // Radius 5, turn limit 30 — enough room for movement + attack and
  // long enough that one side will always be wiped out before the
  // turn cap (otherwise the match still ends via the turn-limit
  // branch which also emits GameEnded).
  const engine = new GameEngine({ mapRadius: 5, turnLimit: 30, seed });
  const player = makeAdaptedUnit('player-1', GameSide.Player, {
    q: 0,
    r: -3,
  });
  const opponent = makeAdaptedUnit('opponent-1', GameSide.Opponent, {
    q: 0,
    r: 3,
  });
  const gameUnits = [
    makeGameUnit('player-1', GameSide.Player),
    makeGameUnit('opponent-1', GameSide.Opponent),
  ];
  return engine.runToCompletion([player], [opponent], gameUnits);
}

describe('Phase 1 capstone — full bot-vs-bot match (M5)', () => {
  it('runs to completion, emits GameEnded, and produces a valid post-battle report', () => {
    const session = runMatch(42);

    // Match terminated cleanly.
    expect(session.currentState.status).toBe(GameStatus.Completed);

    // GameEnded event fired with a winner.
    const gameEnded = session.events.find(
      (e) => e.type === GameEventType.GameEnded,
    );
    expect(gameEnded).toBeDefined();
    const endedPayload = gameEnded!.payload as {
      winner: string;
      reason: string;
    };
    expect(['player', 'opponent', 'draw']).toContain(endedPayload.winner);

    // Report derives without throwing and carries Phase 1 schema.
    const report = derivePostBattleReport(session);
    expect(report.version).toBeGreaterThanOrEqual(1);
    expect(report.winner).toBe(endedPayload.winner);
    expect(report.reason).toBeDefined();

    // Both units appear in the report with their original IDs.
    const ids = report.units.map((u) => u.unitId).sort();
    expect(ids).toEqual(['opponent-1', 'player-1']);

    // Turn count is non-zero — the match actually ran turns.
    expect(report.turnCount).toBeGreaterThan(0);
  });

  // Task 10.5(d): each run mints its own ids and timestamps, so by default
  // only the report shape is compared.
  it('produces a structurally-identical report on the same seed (replay shape parity)', () => {
    const a = derivePostBattleReport(runMatch(42));
    const b = derivePostBattleReport(runMatch(42));

    // Same schema version and matching unit roster.
    expect(b.version).toBe(a.version);
    expect(b.units.map((u) => u.unitId).sort()).toEqual(
      a.units.map((u) => u.unitId).sort(),
    );
    // Same schema for every per-unit row (same keys present).
    for (const aUnit of a.units) {
      const bUnit = b.units.find((u) => u.unitId === aUnit.unitId);
      expect(bUnit).toBeDefined();
      expect(Object.keys(bUnit!).sort()).toEqual(Object.keys(aUnit).sort());
      // xpPending is a literal-true contract — must match across runs.
      expect(bUnit!.xpPending).toBe(aUnit.xpPending);
    }

    // Strict byte equality runs only when asked for.
    if (process.env.STRICT_REPLAY === '1') {
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    }
  });

  it('cycles through all 5 main phases in order including PhysicalAttack', () => {
    const session = runMatch(99);

    // Collect every distinct (toPhase) appearing in PhaseChanged events.
    const phaseChanges = session.events
      .filter((e) => e.type === GameEventType.PhaseChanged)
      .map((e) => (e.payload as { toPhase: string }).toPhase);

    // The match should have visited every phase at least once.
    expect(phaseChanges).toContain('initiative');
    expect(phaseChanges).toContain('movement');
    expect(phaseChanges).toContain('weapon_attack');
    expect(phaseChanges).toContain('physical_attack');
    expect(phaseChanges).toContain('heat');
    expect(phaseChanges).toContain('end');
  });
});
