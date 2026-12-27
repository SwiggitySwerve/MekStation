import {
  determineMatchTerminalState,
  type IMatchTerminalStateInputs,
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
    ...overrides,
  };
}

describe('determineMatchTerminalState — closed-set classifier', () => {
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

  it('classifies withdrawal when the withdrawal flag is set, ahead of survivor counts', () => {
    expect(
      determineMatchTerminalState(
        buildInputs({
          playerSurvivors: 0,
          opforSurvivors: 0,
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

  it('precedence: survivor counts beat timeout', () => {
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
