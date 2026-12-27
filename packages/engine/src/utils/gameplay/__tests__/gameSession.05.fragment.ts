/**
 * Game Session Tests
 *
 * Comprehensive tests for the game session management module.
 * Tests all exported functions with full coverage of success and error cases.
 */

import { ZodError } from 'zod';

import {
  GameSide,
  GameEventType,
  type IGameUnit,
  type IGameSession,
} from '@/types/gameplay';

import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
  advancePhase,
  rollInitiative,
} from '../gameSession';
import {
  createTestConfig,
  createTestUnit,
  createTestUnits,
} from './game.test-helpers';
import { historicalBattleOpening } from './historicalBattle';

// =============================================================================
// Test Fixtures
// =============================================================================

function createActiveSession(): IGameSession {
  const config = createTestConfig();
  const units = createTestUnits();
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  return session;
}

describe('rollInitiative', () => {
  let originalRandom: () => number;

  beforeEach(() => {
    originalRandom = Math.random;
  });

  afterEach(() => {
    Math.random = originalRandom;
  });

  it('should throw if not in Initiative phase', () => {
    let session = createActiveSession();
    session = advancePhase(session); // -> Movement

    expect(() => rollInitiative(session)).toThrow('Not in initiative phase');
  });

  it('should add initiative roll and explicit initiative order events', () => {
    const session = createActiveSession();
    const eventCount = session.events.length;

    const rolled = rollInitiative(session);

    expect(rolled.events).toHaveLength(eventCount + 2);
    expect(rolled.events.at(-2)?.type).toBe(GameEventType.InitiativeRolled);
    expect(rolled.events.at(-1)?.type).toBe(GameEventType.InitiativeOrderSet);
    expect(rolled.events.at(-1)?.payload).toMatchObject({
      winner: rolled.currentState.initiativeWinner,
      firstMover: rolled.currentState.firstMover,
    });
  });

  it('should set initiative winner when player rolls higher', () => {
    let callCount = 0;
    Math.random = () => {
      callCount++;
      return callCount <= 2 ? 0.9 : 0.1;
    };

    const session = createActiveSession();
    const rolled = rollInitiative(session);

    expect(rolled.currentState.initiativeWinner).toBe(GameSide.Player);
  });

  it('should set initiative winner when opponent rolls higher', () => {
    let callCount = 0;
    Math.random = () => {
      callCount++;
      return callCount <= 2 ? 0.1 : 0.9;
    };

    const session = createActiveSession();
    const rolled = rollInitiative(session);

    expect(rolled.currentState.initiativeWinner).toBe(GameSide.Opponent);
  });

  // MegaMek rerolls tied sides until one is ahead (TurnOrdered.java:512-547).
  it.each([
    ['one tie', [3, 4, 4, 3, 1, 2, 5, 5], 3, 10, GameSide.Opponent],
    ['two ties', [1, 1, 1, 1, 6, 6, 6, 6, 4, 4, 2, 2], 8, 4, GameSide.Player],
  ])(
    'rerolls %s and records the deciding roll',
    (_name, dice, playerRoll, opponentRoll, winner) => {
      const pool = [...dice];
      const rolled = rollInitiative(createActiveSession(), undefined, () => {
        const die = pool.shift();
        if (die === undefined) throw new Error('rolled too many dice');
        return die;
      });
      const event = rolled.events.find(
        (entry) => entry.type === GameEventType.InitiativeRolled,
      )!;

      expect(event.payload).toMatchObject({ playerRoll, opponentRoll, winner });
      expect(rolled.currentState.initiativeWinner).toBe(winner);
      expect(pool).toEqual([]);
    },
  );

  it('compares totals, so a modifier can cause or break a tie', () => {
    let session = createGameSession(createTestConfig(), [
      createTestUnit({
        id: 'player-1',
        side: GameSide.Player,
        initiativeHQBonus: 2,
      }),
      createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
    ]);
    session = startGame(session, GameSide.Player);
    // 4 + 2 ties 6; the reroll of 5 + 2 against 8 goes to the opponent.
    const dice = [2, 2, 3, 3, 2, 3, 4, 4];
    const rolled = rollInitiative(session, undefined, () => dice.shift() ?? 1);

    expect(rolled.currentState.initiativeWinner).toBe(GameSide.Opponent);
    expect(dice).toEqual([]);
  });

  // The first two Math.random calls are the player's dice.
  it.each<{
    title: string;
    playerRandom: number;
    opponentRandom: number;
    requested: [GameSide] | [];
    firstMover: GameSide;
  }>([
    {
      title: 'should allow winner to choose who moves first',
      playerRandom: 0.9,
      opponentRandom: 0.1,
      requested: [GameSide.Player],
      firstMover: GameSide.Player,
    },
    {
      title: 'should default to winner moving second (tactical advantage)',
      playerRandom: 0.9,
      opponentRandom: 0.1,
      requested: [],
      firstMover: GameSide.Opponent,
    },
    {
      title: 'should default to player moving first when opponent wins',
      playerRandom: 0.1,
      opponentRandom: 0.9,
      requested: [],
      firstMover: GameSide.Player,
    },
  ])('$title', ({ playerRandom, opponentRandom, requested, firstMover }) => {
    let callCount = 0;
    Math.random = () => {
      callCount++;
      return callCount <= 2 ? playerRandom : opponentRandom;
    };

    const session = createActiveSession();
    const rolled = rollInitiative(session, ...requested);

    expect(rolled.currentState.firstMover).toBe(firstMover);
  });

  it.each<{ title: string; player: Partial<IGameUnit> }>([
    {
      title:
        'applies source-backed force initiative quirks without changing raw dice fields',
      player: { unitQuirks: ['battle_computer', 'command_mech'] },
    },
    {
      title:
        'uses the highest positive initiative component instead of stacking command with HQ or quirks',
      player: {
        initiativeCommandBonus: 2,
        unitQuirks: ['battle_computer'],
      },
    },
    {
      title: 'does not stack HQ and quirk force initiative bonuses',
      player: { initiativeHQBonus: 2, unitQuirks: ['battle_computer'] },
    },
  ])('$title', ({ player }) => {
    const config = createTestConfig();
    const units = [
      createTestUnit({ id: 'player-1', side: GameSide.Player, ...player }),
      createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
    ];
    let session = createGameSession(config, units);
    session = startGame(session, GameSide.Player);
    const dice = [1, 1, 2, 3];

    const rolled = rollInitiative(session, undefined, () => dice.shift() ?? 1);
    const event = rolled.events.find(
      (entry) => entry.type === GameEventType.InitiativeRolled,
    )!;

    expect(rolled.currentState.initiativeWinner).toBe(GameSide.Opponent);
    expect(event.payload).toMatchObject({
      playerRoll: 2,
      opponentRoll: 5,
      playerModifier: 2,
      opponentModifier: 0,
      playerTotal: 4,
      opponentTotal: 5,
      winner: GameSide.Opponent,
    });
  });

  it('does not infer initiative equipment bonuses from command-looking metadata', () => {
    const config = createTestConfig();
    const commandLookingUnit = {
      ...createTestUnit({
        id: 'player-1',
        name: 'Command Console HQ',
        side: GameSide.Player,
        unitRef: 'command-console-hq',
      }),
      cockpitType: 'Command Console',
      equipment: [
        {
          id: 'Communications Equipment',
          location: 'HEAD',
          tons: 7,
        },
      ],
    } as IGameUnit & {
      readonly cockpitType: string;
      readonly equipment: readonly {
        readonly id: string;
        readonly location: string;
        readonly tons: number;
      }[];
    };
    const units = [
      commandLookingUnit,
      createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
    ];
    // New recordings reject unknown fields. Retained recordings can carry
    // these fields, but initiative must ignore them.
    expect(() => createGameSession(config, units)).toThrow(ZodError);
    const id = 'legacy-command-metadata';
    let session = hydrateGameSessionFromEvents(id, [
      historicalBattleOpening(id, config, units),
    ]);
    expect(session.units[0]).toEqual(commandLookingUnit);
    session = startGame(session, GameSide.Player);
    const dice = [1, 1, 2, 3];

    const rolled = rollInitiative(session, undefined, () => dice.shift() ?? 1);
    const event = rolled.events.find(
      (entry) => entry.type === GameEventType.InitiativeRolled,
    )!;

    expect(rolled.currentState.initiativeWinner).toBe(GameSide.Opponent);
    expect(event.payload).toMatchObject({
      playerRoll: 2,
      opponentRoll: 5,
      winner: GameSide.Opponent,
    });
    expect(event.payload).not.toHaveProperty('playerModifier');
    expect(event.payload).not.toHaveProperty('opponentModifier');
    expect(event.payload).not.toHaveProperty('playerTotal');
    expect(event.payload).not.toHaveProperty('opponentTotal');
  });
});
