/**
 * Closed-set hygiene tests for the engine-layer match terminal state
 * (P0.5 of `add-combat-fidelity-suite`).
 *
 * Coverage:
 *  - TS-level: assignment to literals outside the closed union is
 *    rejected by the compiler (`@ts-expect-error`).
 *  - Runtime: synthetic match-end states map to the expected enum
 *    value via `determineMatchTerminalState`.
 */

import type { PilotMatchTerminalState } from '@/types/gameplay/CombatInterfaces';

import {
  determineMatchTerminalState,
  type IMatchTerminalStateInputs,
  type MatchTerminalState,
} from '../matchTerminalState';

const MAX_TURNS = 100;

/**
 * Build a baseline 2v2 match-end input. Tests override fields per
 * scenario to keep the intent obvious.
 */
function buildInputs(
  overrides: Partial<IMatchTerminalStateInputs> = {},
): IMatchTerminalStateInputs {
  return {
    playerSurvivors: 2,
    opforSurvivors: 2,
    playerRosterSize: 2,
    opforRosterSize: 2,
    turnsElapsed: 5,
    maxTurns: MAX_TURNS,
    hadWithdrawal: false,
    hadForfeit: false,
    ...overrides,
  };
}

describe('determineMatchTerminalState — closed-set classifier', () => {
  it('rejects literals outside the closed match-state union at the type level', () => {
    // The four sentinels below MUST fail compilation. Each line is
    // wrapped in `@ts-expect-error` so the test fails if any of them
    // ever become assignable. This is the spec's "MUST NOT be combined"
    // and "MUST be one of the 7 values" enforcement at the TS layer.
    const ok: MatchTerminalState = 'player_victory';
    expect(ok).toBe('player_victory');

    // @ts-expect-error — kebab-case forbidden.
    const bad1: MatchTerminalState = 'player-victory';
    // @ts-expect-error — combined values forbidden.
    const bad2: MatchTerminalState = 'wounded_and_unconscious';
    // @ts-expect-error — outside closed set.
    const bad3: MatchTerminalState = 'tie';
    // @ts-expect-error — empty string forbidden.
    const bad4: MatchTerminalState = '';

    // Reference the variables so eslint / no-unused-vars is happy.
    expect([bad1, bad2, bad3, bad4]).toHaveLength(4);
  });

  it('rejects literals outside the closed pilot-state union at the type level', () => {
    const ok: PilotMatchTerminalState = 'kia';
    expect(ok).toBe('kia');

    // @ts-expect-error — campaign-level enum value, distinct from match-terminal.
    const bad1: PilotMatchTerminalState = 'mia';
    // @ts-expect-error — not part of the per-match taxonomy.
    const bad2: PilotMatchTerminalState = 'retired';
    // @ts-expect-error — kebab.
    const bad3: PilotMatchTerminalState = 'unhurt-conscious';

    expect([bad1, bad2, bad3]).toHaveLength(3);
  });

  it('classifies player_victory when opfor is wiped and player has survivors', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({ playerSurvivors: 2, opforSurvivors: 0 }),
      ),
    ).toBe('player_victory');
  });

  it('classifies opfor_victory when player is wiped and opfor has survivors', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({ playerSurvivors: 0, opforSurvivors: 2 }),
      ),
    ).toBe('opfor_victory');
  });

  it('classifies mutual_destruction when both sides have zero survivors', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({ playerSurvivors: 0, opforSurvivors: 0 }),
      ),
    ).toBe('mutual_destruction');
  });

  it('classifies timeout when turns reach MAX_TURNS with units alive on both sides', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({ turnsElapsed: 100, maxTurns: 100 }),
      ),
    ).toBe('timeout');
  });

  it.each(['player', 'opponent'] as const)(
    'honors a resolved %s objective winner with survivors on both sides at the limit',
    (winner) => {
      expect(
        determineMatchTerminalState(
          buildInputs({ winner, turnsElapsed: 3, maxTurns: 3 }),
        ),
      ).toBe(winner === 'player' ? 'player_victory' : 'opfor_victory');
    },
  );

  it('classifies a critical halt at the limit as draw rather than timeout', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          haltedByCriticalAnomaly: true,
          turnsElapsed: 3,
          maxTurns: 3,
        }),
      ),
    ).toBe('draw');
  });

  it('preserves explicit-exit precedence over a resolved winner', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({ winner: 'player', hadForfeit: true }),
      ),
    ).toBe('forfeit');
    expect(
      determineMatchTerminalState(
        buildInputs({ winner: 'opponent', hadWithdrawal: true }),
      ),
    ).toBe('withdrawal');
  });

  it('classifies draw when neither side meets victory conditions before timeout', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 1,
          opforSurvivors: 1,
          turnsElapsed: 50,
          maxTurns: 100,
        }),
      ),
    ).toBe('draw');
  });

  it('classifies forfeit when the forfeit flag is set, regardless of unit counts', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 0,
          opforSurvivors: 0,
          hadForfeit: true,
        }),
      ),
    ).toBe('forfeit');
  });

  it('classifies withdrawal when the withdrawal flag is set, ahead of survivor counts', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 0,
          opforSurvivors: 2,
          hadWithdrawal: true,
        }),
      ),
    ).toBe('withdrawal');
  });

  it('treats zero-roster on one side as draw, not mutual_destruction', () => {
    // Defensive guard from the classifier — an empty roster shouldn't
    // synthesize a "destruction" outcome.
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 0,
          opforSurvivors: 0,
          playerRosterSize: 0,
          opforRosterSize: 0,
        }),
      ),
    ).toBe('draw');
  });

  it('precedence: forfeit beats withdrawal, withdrawal beats survivor counts, survivor counts beat timeout', () => {
    // forfeit dominates withdrawal
    expect(
      determineMatchTerminalState(
        buildInputs({ hadForfeit: true, hadWithdrawal: true }),
      ),
    ).toBe('forfeit');

    // survivor counts dominate timeout (would be timeout otherwise)
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 2,
          opforSurvivors: 0,
          turnsElapsed: 100,
        }),
      ),
    ).toBe('player_victory');
  });
});

describe('Match terminal state — survivor and withdrawal outcomes', () => {
  it('classifies withdrawal ahead of mutual_destruction when both sides have no survivors', () => {
    const withWithdrawal = buildInputs({
      playerSurvivors: 0,
      opforSurvivors: 0,
      hadWithdrawal: true,
    });
    expect(determineMatchTerminalState(withWithdrawal)).toBe('withdrawal');
  });

  it('player_victory requires at least one operational player unit and full opfor elimination', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 1,
          opforSurvivors: 0,
          playerRosterSize: 2,
          opforRosterSize: 3,
        }),
      ),
    ).toBe('player_victory');

    // Symmetry — opfor side.
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 0,
          opforSurvivors: 1,
          playerRosterSize: 3,
          opforRosterSize: 2,
        }),
      ),
    ).toBe('opfor_victory');
  });
});
