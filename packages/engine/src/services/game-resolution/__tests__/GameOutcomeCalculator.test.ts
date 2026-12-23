/**
 * Tests for Game Outcome Calculator.
 *
 * A turn limit reached with both sides standing is a draw (MegaMek
 * 48fcb2f64 VictoryHelper, no victory points). Damage dealt and
 * surviving-unit counts are reported but do not decide the winner.
 */

import {
  IGameState,
  IGameConfig,
  IGameEvent,
  GameStatus,
  GamePhase,
  GameSide,
  GameEventType,
  LockState,
  IUnitGameState,
  Facing,
  MovementType,
} from '@/types/gameplay';

import {
  calculateCombatStats,
  calculateGameOutcome,
  isGameEnded,
  determineWinner,
  IOutcomeCalculationInput,
} from '../GameOutcomeCalculator';

// =============================================================================
// Test Helpers
// =============================================================================

function createMockUnit(
  id: string,
  side: GameSide,
  destroyed: boolean = false,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function createMockState(
  playerUnits: Array<{
    id: string;
    destroyed: boolean;
    overrides?: Partial<IUnitGameState>;
  }>,
  opponentUnits: Array<{
    id: string;
    destroyed: boolean;
    overrides?: Partial<IUnitGameState>;
  }>,
  turn: number = 1,
): IGameState {
  const units: Record<string, IUnitGameState> = {};

  for (const u of playerUnits) {
    units[u.id] = createMockUnit(
      u.id,
      GameSide.Player,
      u.destroyed,
      u.overrides,
    );
  }
  for (const u of opponentUnits) {
    units[u.id] = createMockUnit(
      u.id,
      GameSide.Opponent,
      u.destroyed,
      u.overrides,
    );
  }

  return {
    gameId: 'test-game',
    status: GameStatus.Active,
    turn,
    phase: GamePhase.Initiative,
    activationIndex: 0,
    units,
    turnEvents: [],
  };
}

function createMockConfig(turnLimit: number = 0): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function createMockInput(
  state: IGameState,
  config: IGameConfig,
  events: readonly IGameEvent[] = [],
): IOutcomeCalculationInput {
  return {
    state,
    events,
    config,
    startedAt: '2024-01-01T00:00:00Z',
    endedAt: '2024-01-01T01:00:00Z',
  };
}

/**
 * Build a synthetic DamageApplied event. The calculator sums per-side
 * damage from these payloads for the reported damage totals.
 */
function makeDamageEvent(
  targetUnitId: string,
  damage: number,
  sourceUnitId?: string,
): IGameEvent {
  return {
    id: `dmg-${targetUnitId}-${damage}`,
    gameId: 'test-game',
    sequence: 0,
    timestamp: '2024-01-01T00:30:00Z',
    type: GameEventType.DamageApplied,
    turn: 5,
    phase: GamePhase.WeaponAttack,
    actorId: 'attacker',
    payload: {
      unitId: targetUnitId,
      sourceUnitId,
      location: 'center_torso',
      damage,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: false,
    },
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('GameOutcomeCalculator', () => {
  describe('calculateGameOutcome', () => {
    it.each([
      [GameSide.Opponent, 'concede', 'concede'],
      [GameSide.Player, 'concede', 'concede'],
      ['draw', 'concede', 'concede'],
      [GameSide.Opponent, 'objective', 'objective'],
      [GameSide.Player, 'turn_limit', 'turn_limit'],
      ['draw', 'turn_limit', 'turn_limit'],
      ['draw', 'aborted', 'aborted'],
    ] as const)(
      'preserves the recorded completed %s/%s decision',
      (winner, recordedReason, reason) => {
        const active = createMockState(
          [{ id: 'p1', destroyed: false }],
          [{ id: 'o1', destroyed: false }],
          30,
        );
        const state: IGameState = {
          ...active,
          status: GameStatus.Completed,
          result: { winner, reason: recordedReason },
        };
        const input = createMockInput(state, createMockConfig(20), [
          makeDamageEvent('p1', 28),
        ]);
        const outcome = calculateGameOutcome(input);
        expect(outcome.winner).toBe(winner);
        expect(outcome.reason).toBe(reason);
        expect(outcome.playerUnitsSurviving).toBe(1);
        expect(outcome.opponentUnitsSurviving).toBe(1);
        expect(outcome.opponentDamageDealt).toBe(28);
        expect(outcome.playerDamageDealt).toBe(0);
        expect(outcome.turnsPlayed).toBe(30);
        expect(outcome.durationMs).toBe(3600000);
      },
    );

    it.each([
      [GameSide.Player, false, true, 'elimination'],
      ['draw', true, true, 'mutual_destruction'],
    ] as const)(
      'retains the destruction representation for %s',
      (winner, playerDestroyed, opponentDestroyed, reason) => {
        const state: IGameState = {
          ...createMockState(
            [{ id: 'p1', destroyed: playerDestroyed }],
            [{ id: 'o1', destroyed: opponentDestroyed }],
          ),
          status: GameStatus.Completed,
          result: { winner, reason: 'destruction' },
        };
        expect(
          calculateGameOutcome(createMockInput(state, createMockConfig())),
        ).toMatchObject({
          winner,
          reason,
        });
      },
    );

    it('does not treat an Active-state stale result as a completed decision', () => {
      const state: IGameState = {
        ...createMockState(
          [{ id: 'p1', destroyed: false }],
          [{ id: 'o1', destroyed: true }],
        ),
        result: { winner: GameSide.Opponent, reason: 'concede' },
      };
      expect(
        calculateGameOutcome(createMockInput(state, createMockConfig())),
      ).toMatchObject({
        winner: GameSide.Player,
        reason: 'elimination',
      });
    });

    it('should detect player victory by elimination', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('player');
      expect(outcome.reason).toBe('elimination');
      expect(outcome.playerUnitsSurviving).toBe(1);
      expect(outcome.opponentUnitsSurviving).toBe(0);
      expect(outcome.opponentUnitsDestroyed).toBe(1);
    });

    it('should detect opponent victory by elimination', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: true }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('opponent');
      expect(outcome.reason).toBe('elimination');
      expect(outcome.playerUnitsSurviving).toBe(0);
      expect(outcome.opponentUnitsSurviving).toBe(1);
    });

    it('should detect draw by mutual destruction', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: true }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('draw');
      expect(outcome.reason).toBe('mutual_destruction');
    });

    it('treats ejected units as exited combat without counting them destroyed', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false, overrides: { hasEjected: true } }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('opponent');
      expect(outcome.reason).toBe('elimination');
      expect(outcome.playerUnitsSurviving).toBe(0);
      expect(outcome.playerUnitsDestroyed).toBe(0);
      expect(outcome.description).toContain('exited combat');
    });

    it.each([
      [1, '1 unit survived.'],
      [2, '2 units survived.'],
    ])(
      'describes %i surviving player unit(s) after an elimination win',
      (survivors, text) => {
        const players = Array.from({ length: survivors }, (_, index) => ({
          id: `p${index + 1}`,
          destroyed: false,
        }));
        const state = createMockState(players, [{ id: 'o1', destroyed: true }]);
        const outcome = calculateGameOutcome(
          createMockInput(state, createMockConfig()),
        );
        expect(outcome.description).toBe(
          `Victory! All enemy units destroyed or exited combat. ${text}`,
        );
      },
    );

    it('treats retreated units as exited combat without counting them destroyed', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false, overrides: { hasRetreated: true } }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('opponent');
      expect(outcome.reason).toBe('elimination');
      expect(outcome.playerUnitsSurviving).toBe(0);
      expect(outcome.playerUnitsDestroyed).toBe(0);
    });

    it('uses the recorded shooter even for intercepted friendly damage and gives no credit to an unknown id', () => {
      const state = createMockState(
        [
          { id: 'p1', destroyed: false },
          { id: 'ship', destroyed: false },
        ],
        [{ id: 'o1', destroyed: false }],
      );
      const events = [
        makeDamageEvent('ship', 5, 'p1'),
        makeDamageEvent('ship', 9, 'missing'),
        makeDamageEvent('o1', 3),
        makeDamageEvent('p1', 1),
      ];
      const totals = { playerDamageDealt: 8, opponentDamageDealt: 1 };
      expect(
        calculateGameOutcome(
          createMockInput(state, createMockConfig(), events),
        ),
      ).toMatchObject(totals);
      expect(calculateCombatStats(events, state.units)).toMatchObject(totals);
    });

    describe('critical hit count', () => {
      const units = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
      ).units;
      const event = (
        type: GameEventType,
        sequence: number,
        payload: Record<string, unknown>,
      ): IGameEvent => ({
        id: `${type}-${sequence}`,
        gameId: 'test-game',
        sequence,
        timestamp: '2024-01-01T00:30:00Z',
        type,
        turn: 3,
        phase: GamePhase.WeaponAttack,
        actorId: 'p1',
        payload,
      });
      const resolved = (sequence: number, componentName: string) =>
        event(GameEventType.CriticalHitResolved, sequence, {
          unitId: 'o1',
          location: 'left_arm',
          slotIndex: sequence,
          componentType: 'actuator',
          componentName,
          effect: 'destroyed',
          destroyed: true,
        });
      const legacy = (sequence: number, count?: number) =>
        event(GameEventType.CriticalHit, sequence, {
          unitId: 'o1',
          location: 'left_arm',
          sourceUnitId: 'p1',
          component: 'actuator',
          ...(count === undefined ? {} : { count }),
        });
      const criticalHits = (events: readonly IGameEvent[]) =>
        calculateCombatStats(events, units).criticalHits;

      it('counts interactive critical_hit_resolved events without a legacy prelude', () => {
        expect(
          criticalHits([
            resolved(1, 'Hand Actuator'),
            resolved(2, 'Lower Arm Actuator'),
            resolved(3, 'Medium Laser'),
            resolved(4, 'Heat Sink'),
          ]),
        ).toBe(4);
      });

      it('counts runner dual emission once per resolved slot', () => {
        expect(
          criticalHits([
            legacy(1, 1),
            resolved(2, 'Hand Actuator'),
            legacy(3, 1),
            resolved(4, 'Medium Laser'),
          ]),
        ).toBe(2);
      });

      it('counts every slot when a log mixes paired and resolved-only crits', () => {
        // A heat crit pairs CriticalHit (count 1) with CriticalHitResolved;
        // weapon crits in the same interactive log emit only the resolved event.
        expect(
          criticalHits([
            legacy(1, 1),
            resolved(2, 'Heat Sink'),
            resolved(3, 'Medium Laser'),
            resolved(4, 'Hand Actuator'),
          ]),
        ).toBe(3);
      });

      it('keeps legacy critical_hit counts for records without resolved events', () => {
        expect(criticalHits([legacy(1), legacy(2, 2)])).toBe(3);
      });

      it('reports zero when no critical event was recorded', () => {
        expect(criticalHits([makeDamageEvent('o1', 5, 'p1')])).toBe(0);
      });
    });

    it('draws at the turn limit when the player leads on damage and survivors', () => {
      // Player-side dealt 300 damage to o1, opponent-side dealt 200
      // split across p1+p2, and the player has 2 survivors to 1. Both
      // sides still stand, so the turn limit is a draw.
      const state = createMockState(
        [
          { id: 'p1', destroyed: false },
          { id: 'p2', destroyed: false },
        ],
        [{ id: 'o1', destroyed: false }],
        10,
      );
      const config = createMockConfig(10);
      const events: IGameEvent[] = [
        makeDamageEvent('o1', 300), // player dealt 300 to opponent unit
        makeDamageEvent('p1', 100), // opponent dealt 100 to player unit
        makeDamageEvent('p2', 100), // opponent dealt 100 to player unit
      ];
      const input = createMockInput(state, config, events);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('draw');
      expect(outcome.reason).toBe('turn_limit');
      expect(outcome.playerUnitsSurviving).toBe(2);
      expect(outcome.opponentUnitsSurviving).toBe(1);
      expect(outcome.turnsPlayed).toBe(state.turn);
      expect(outcome.playerDamageDealt).toBe(300);
      expect(outcome.opponentDamageDealt).toBe(200);
    });

    it('draws at the turn limit when the opponent leads on damage and survivors', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [
          { id: 'o1', destroyed: false },
          { id: 'o2', destroyed: false },
        ],
        10,
      );
      const config = createMockConfig(10);
      const events: IGameEvent[] = [
        makeDamageEvent('p1', 300),
        makeDamageEvent('o1', 100),
        makeDamageEvent('o2', 100),
      ];
      const input = createMockInput(state, config, events);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('draw');
      expect(outcome.reason).toBe('turn_limit');
    });

    it('should handle turn limit draw', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        10,
      );
      const config = createMockConfig(10);
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.winner).toBe('draw');
      expect(outcome.reason).toBe('turn_limit');
    });

    it('should calculate duration correctly', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();
      const input: IOutcomeCalculationInput = {
        state,
        events: [],
        config,
        startedAt: '2024-01-01T00:00:00Z',
        endedAt: '2024-01-01T00:30:00Z', // 30 minutes
      };

      const outcome = calculateGameOutcome(input);

      expect(outcome.durationMs).toBe(30 * 60 * 1000); // 30 minutes in ms
    });

    it('should count units correctly', () => {
      const state = createMockState(
        [
          { id: 'p1', destroyed: false },
          { id: 'p2', destroyed: true },
          { id: 'p3', destroyed: false },
        ],
        [
          { id: 'o1', destroyed: true },
          { id: 'o2', destroyed: true },
        ],
      );
      const config = createMockConfig();
      const input = createMockInput(state, config);

      const outcome = calculateGameOutcome(input);

      expect(outcome.playerUnitsSurviving).toBe(2);
      expect(outcome.playerUnitsDestroyed).toBe(1);
      expect(outcome.opponentUnitsSurviving).toBe(0);
      expect(outcome.opponentUnitsDestroyed).toBe(2);
    });

    it('does not label an early non-elimination adjudication as turn limit', () => {
      const state = createMockState(
        [
          { id: 'p1', destroyed: false },
          { id: 'p2', destroyed: false },
        ],
        [{ id: 'o1', destroyed: false }],
        4,
      );
      const config = createMockConfig(9);
      const events: IGameEvent[] = [
        makeDamageEvent('o1', 12),
        makeDamageEvent('p1', 8),
      ];
      const input = createMockInput(state, config, events);

      const outcome = calculateGameOutcome(input);

      expect(outcome.reason).toBe('objective');
      expect(outcome.reason).not.toBe('turn_limit');
      expect(outcome.turnsPlayed).toBe(4);
      expect(outcome.playerUnitsDestroyed).toBe(0);
      expect(outcome.opponentUnitsDestroyed).toBe(0);
      expect(outcome.playerDamageDealt).toBe(12);
      expect(outcome.opponentDamageDealt).toBe(8);
    });
  });

  describe('isGameEnded', () => {
    it('should return true when player is eliminated', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: true }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();

      expect(isGameEnded(state, config)).toBe(true);
    });

    it('should return true when opponent is eliminated', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();

      expect(isGameEnded(state, config)).toBe(true);
    });

    it('should return true when all player units have ejected', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false, overrides: { hasEjected: true } }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();

      expect(isGameEnded(state, config)).toBe(true);
    });

    // @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
    it('plays the last alternating round through heat while earlier releases retain their recorded cutoff', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        1,
      );
      const config = createMockConfig(1);
      expect(isGameEnded(state, config)).toBe(true);
      const live = { ...state, sequencedTurns: true as const };
      for (const phase of [
        GamePhase.Initiative,
        GamePhase.Movement,
        GamePhase.WeaponAttack,
        GamePhase.PhysicalAttack,
        GamePhase.Heat,
      ]) {
        const playing = { ...live, phase };
        expect(isGameEnded(playing, config)).toBe(false);
        expect(determineWinner(playing, config)).toBeNull();
      }
      const end = { ...live, phase: GamePhase.End };
      expect(isGameEnded(end, config)).toBe(true);
      expect(determineWinner(end, config)).toBe('draw');
      expect(calculateGameOutcome(createMockInput(end, config)).reason).toBe(
        'turn_limit',
      );
      expect(isGameEnded(end, createMockConfig(0))).toBe(false);
      expect(
        isGameEnded({ ...live, units: { p1: live.units.p1 } }, config),
      ).toBe(true);
    });

    it('should return true when turn limit exceeded', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        11, // Turn 11
      );
      const config = createMockConfig(10);

      expect(isGameEnded(state, config)).toBe(true);
    });

    it('should return false when game continues', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        5,
      );
      const config = createMockConfig(10);

      expect(isGameEnded(state, config)).toBe(false);
    });

    it('should return false when no turn limit', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        100,
      );
      const config = createMockConfig(0);

      expect(isGameEnded(state, config)).toBe(false);
    });

    it.each([
      {
        label: 'both forces fully alive',
        playerDestroyed: [false, false],
        opponentDestroyed: [false, false],
        ended: false,
        winner: null,
      },
      {
        label: 'player partially destroyed and opponent alive',
        playerDestroyed: [true, false],
        opponentDestroyed: [false, false],
        ended: false,
        winner: null,
      },
      {
        label: 'opponent partially destroyed and player alive',
        playerDestroyed: [false, false],
        opponentDestroyed: [true, false],
        ended: false,
        winner: null,
      },
      {
        label: 'player fully destroyed',
        playerDestroyed: [true, true],
        opponentDestroyed: [false, false],
        ended: true,
        winner: 'opponent' as const,
      },
      {
        label: 'opponent fully destroyed',
        playerDestroyed: [false, false],
        opponentDestroyed: [true, true],
        ended: true,
        winner: 'player' as const,
      },
      {
        label: 'both forces fully destroyed',
        playerDestroyed: [true, true],
        opponentDestroyed: [true, true],
        ended: true,
        winner: 'draw' as const,
      },
    ])(
      'matches elimination outcome predicate for $label',
      ({ playerDestroyed, opponentDestroyed, ended, winner }) => {
        const state = createMockState(
          playerDestroyed.map((destroyed, index) => ({
            id: `p${index + 1}`,
            destroyed,
          })),
          opponentDestroyed.map((destroyed, index) => ({
            id: `o${index + 1}`,
            destroyed,
          })),
        );
        const config = createMockConfig();

        expect(isGameEnded(state, config)).toBe(ended);
        expect(determineWinner(state, config)).toBe(winner);
      },
    );
  });

  describe('determineWinner', () => {
    it('should return player when opponent eliminated', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();

      expect(determineWinner(state, config)).toBe('player');
    });

    it('should return opponent when player eliminated', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: true }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();

      expect(determineWinner(state, config)).toBe('opponent');
    });

    it('should return opponent when all player units have ejected', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false, overrides: { hasEjected: true } }],
        [{ id: 'o1', destroyed: false }],
      );
      const config = createMockConfig();

      expect(determineWinner(state, config)).toBe('opponent');
    });

    it('should return draw when both eliminated', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: true }],
        [{ id: 'o1', destroyed: true }],
      );
      const config = createMockConfig();

      expect(determineWinner(state, config)).toBe('draw');
    });

    it('should return null when game not over', () => {
      const state = createMockState(
        [{ id: 'p1', destroyed: false }],
        [{ id: 'o1', destroyed: false }],
        5,
      );
      const config = createMockConfig(10);

      expect(determineWinner(state, config)).toBeNull();
    });
  });
});
