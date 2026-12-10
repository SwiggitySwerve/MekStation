/**
 * Characterization of spectator stepping (VM-R1 PR2). A seeded AI-vs-AI
 * session is stepped to game over through `useSpectatorPlayback`'s
 * step-forward control, and must produce exactly the event stream and
 * result of a reference driver that spells out the spectator turn: advance
 * Initiative; for Movement, WeaponAttack and PhysicalAttack run the Player
 * then the Opponent AI and advance; advance Heat; advance End. The store's
 * session is synced after every turn that continues and left alone on the
 * turn that ends the game.
 */

import { act, renderHook } from '@testing-library/react';

import type { IWeapon } from '@/simulation/ai/types';

import { useSpectatorPlayback } from '@/components/gameplay/useSpectatorPlayback';
import { GameEngine } from '@/engine/GameEngine';
import { type IAdaptedUnit } from '@/engine/types';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';

const SEED = 704511;
const TURN_LIMIT = 8;
const STEP_BOUND = 50;

function weapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function adaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -3 } : { q: 0, r: 3 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [weapon(`${id}-ml-1`), weapon(`${id}-ml-2`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

const GAME_UNITS: readonly IGameUnit[] = [
  {
    id: 'player-1',
    name: 'Atlas',
    side: GameSide.Player,
    unitRef: 'player-1',
    pilotRef: 'pilot-player',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'opponent-1',
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: 'opponent-1',
    pilotRef: 'pilot-opponent',
    gunnery: 4,
    piloting: 5,
  },
];

function createSession() {
  return new GameEngine({
    seed: SEED,
    turnLimit: TURN_LIMIT,
    mapRadius: 6,
  }).createInteractiveSession(
    [adaptedUnit('player-1', GameSide.Player)],
    [adaptedUnit('opponent-1', GameSide.Opponent)],
    GAME_UNITS,
  );
}

type Session = ReturnType<typeof createSession>;

/** Today's spectator turn, written out. Returns false once the game is over. */
function referenceTurn(session: Session): boolean {
  if (session.isGameOver()) return false;
  const advanceIf = (phase: GamePhase) => {
    if (session.getState().phase === phase) session.advancePhase();
  };
  const aiPhase = (phase: GamePhase) => {
    if (session.getState().phase !== phase) return;
    session.runAITurn(GameSide.Player);
    session.runAITurn(GameSide.Opponent);
    session.advancePhase();
  };
  advanceIf(GamePhase.Initiative);
  aiPhase(GamePhase.Movement);
  aiPhase(GamePhase.WeaponAttack);
  aiPhase(GamePhase.PhysicalAttack);
  advanceIf(GamePhase.Heat);
  advanceIf(GamePhase.End);
  return !session.isGameOver();
}

/** Strip per-run random ids and wall-clock fields. */
function normalize(events: readonly IGameEvent[]): readonly unknown[] {
  return events.map(
    ({ id: _id, timestamp: _timestamp, gameId: _gameId, ...rest }) => rest,
  );
}

function normalizeResult(session: Session) {
  const result = session.getResult();
  if (!result) return null;
  const { durationMs: _durationMs, ...rest } = result;
  return rest;
}

afterEach(() => {
  act(() => {
    useGameplayStore.getState().reset();
  });
});

describe('spectator stepping (characterization)', () => {
  it('steps a seeded AI-vs-AI battle to game over exactly like the reference turn', () => {
    const reference = createSession();
    let referenceTurns = 0;
    while (referenceTurn(reference)) {
      referenceTurns += 1;
      if (referenceTurns > STEP_BOUND) throw new Error('reference never ended');
    }
    referenceTurns += 1;
    expect(reference.isGameOver()).toBe(true);

    const live = createSession();
    act(() => {
      useGameplayStore.getState().setSpectatorMode(live, {
        enabled: true,
        playing: false,
        speed: 1,
      });
    });
    const { result } = renderHook(() =>
      useSpectatorPlayback({
        interactiveSession: live,
        initialPlaying: false,
        initialSpeed: 1,
      }),
    );

    let steps = 0;
    let lastSynced: IGameSession | null = useGameplayStore.getState().session;
    while (!result.current.gameOver) {
      act(() => {
        result.current.handleStepForward();
      });
      steps += 1;
      if (steps > STEP_BOUND) throw new Error('spectator never ended');
      if (!result.current.gameOver) {
        // A continuing turn syncs the store to the live session.
        expect(useGameplayStore.getState().session).toBe(live.getSession());
        lastSynced = useGameplayStore.getState().session;
      }
    }

    expect(steps).toBe(referenceTurns);
    expect(live.isGameOver()).toBe(true);
    // The game-ending turn leaves the store on the last continuing turn.
    expect(useGameplayStore.getState().session).toBe(lastSynced);
    expect(normalize(live.getSession().events)).toEqual(
      normalize(reference.getSession().events),
    );
    expect(normalizeResult(live)).toEqual(normalizeResult(reference));
    expect(normalizeResult(live)).not.toBeNull();
    expect(result.current.playing).toBe(false);

    // Stepping after game over changes nothing.
    const eventCount = live.getSession().events.length;
    act(() => {
      result.current.handleStepForward();
    });
    expect(live.getSession().events.length).toBe(eventCount);
    expect(useGameplayStore.getState().session).toBe(lastSynced);
    expect(result.current.gameOver).toBe(true);
  });
});
