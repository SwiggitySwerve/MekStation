/**
 * Scenario objective lifecycle events + control pass.
 *
 * Covers the `scenario-objectives` delta-spec scenarios for Objective
 * Lifecycle Events (emit on capture, deterministic, event-log replay).
 */

import type {
  IObjectiveCapturedPayload,
  IObjectiveProgressPayload,
} from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { deriveState } from '@/utils/gameplay/gameState';

import { runObjectiveControlPass } from '../objectiveEvents';
import { marker as baseMarker, state, unit } from './objective.test-helpers';

// =============================================================================
// Fixtures
// =============================================================================

/** The events cases hold a marker for three turns. */
const marker = (overrides: Partial<IObjectiveMarker> = {}) =>
  baseMarker({ holdTurnsRequired: 3, ...overrides });

// =============================================================================
// Lifecycle event emission
// =============================================================================

describe('runObjectiveControlPass — capture emits ObjectiveCaptured', () => {
  it('appends an ObjectiveCaptured event with id, side, and turn', () => {
    const s = state([unit('player-1', GameSide.Player, 0, 0)], {
      '0,0': marker(),
    });
    const pass = runObjectiveControlPass('g', s, 10, 4, GamePhase.End);

    const captured = pass.events.find(
      (e) => e.type === GameEventType.ObjectiveCaptured,
    );
    expect(captured).toBeDefined();
    const payload = captured!.payload as IObjectiveCapturedPayload;
    expect(payload.objectiveId).toBe('objective-1');
    expect(payload.capturingSide).toBe('player');
    expect(payload.turn).toBe(4);
    expect(captured!.sequence).toBeGreaterThanOrEqual(10);

    // Marker was advanced in the returned objective map.
    expect(pass.objectives['0,0'].controlSide).toBe('player');
    expect(pass.objectives['0,0'].holdProgress).toBe(1);
  });

  it('emits an ObjectiveProgress event when hold progress changes', () => {
    const s = state([unit('player-1', GameSide.Player, 0, 0)], {
      '0,0': marker({ controlSide: 'player', holdProgress: 1 }),
    });
    const pass = runObjectiveControlPass('g', s, 0, 2, GamePhase.End);
    const progress = pass.events.find(
      (e) => e.type === GameEventType.ObjectiveProgress,
    );
    expect(progress).toBeDefined();
    const payload = progress!.payload as IObjectiveProgressPayload;
    expect(payload.holdProgress).toBe(2);
    expect(payload.holdTurnsRequired).toBe(3);
  });

  it('emits an ObjectiveLost event when a controlled hex is contested', () => {
    const s = state(
      [
        unit('player-1', GameSide.Player, 0, 0),
        unit('opponent-1', GameSide.Opponent, 0, 0),
      ],
      { '0,0': marker({ controlSide: 'player', holdProgress: 2 }) },
    );
    const pass = runObjectiveControlPass('g', s, 0, 5, GamePhase.End);
    expect(
      pass.events.some((e) => e.type === GameEventType.ObjectiveLost),
    ).toBe(true);
    expect(pass.objectives['0,0'].holdProgress).toBe(0);
  });

  it('is a no-op for a markerless state', () => {
    const s = state([unit('player-1', GameSide.Player, 0, 0)], {});
    const pass = runObjectiveControlPass('g', s, 0, 1, GamePhase.End);
    expect(pass.events).toHaveLength(0);
    expect(Object.keys(pass.objectives)).toHaveLength(0);
  });

  it('produces identical events for identical inputs (determinism)', () => {
    const build = () =>
      state([unit('player-1', GameSide.Player, 0, 0)], { '0,0': marker() });
    const a = runObjectiveControlPass('g', build(), 0, 1, GamePhase.End);
    const b = runObjectiveControlPass('g', build(), 0, 1, GamePhase.End);
    expect(a.events.map((e) => [e.type, e.sequence])).toEqual(
      b.events.map((e) => [e.type, e.sequence]),
    );
    expect(a.objectives).toEqual(b.objectives);
  });
});

// =============================================================================
// Event-log replay
// =============================================================================

describe('event log replays objective state', () => {
  it('reconstructs controlSide and holdProgress by replaying the log', () => {
    const objectives = { '0,0': marker({ holdTurnsRequired: 3 }) };
    // Seed event carries the placed markers.
    const created = createGameCreatedEvent({
      gameId: 'g',
      config: {
        mapRadius: 5,
        turnLimit: 10,
        victoryConditions: [],
        optionalRules: [],
      },
      units: [],
      objectives,
    });

    // Run three turns of the control pass with a player unit holding
    // the hex, threading the objective map turn-to-turn.
    const events = [created];
    let liveObjectives: Record<string, IObjectiveMarker> = objectives;
    let sequence = 1;
    for (let turn = 1; turn <= 3; turn++) {
      const s = state(
        [unit('player-1', GameSide.Player, 0, 0)],
        liveObjectives,
        turn,
      );
      const pass = runObjectiveControlPass(
        'g',
        s,
        sequence,
        turn,
        GamePhase.End,
      );
      events.push(...pass.events);
      sequence += pass.events.length;
      liveObjectives = pass.objectives;
    }

    // Replaying the full log from scratch must reconstruct the same
    // objective state the live pass produced.
    const replayed = deriveState('g', events);
    expect(replayed.objectives).toBeDefined();
    expect(replayed.objectives!['0,0'].controlSide).toBe('player');
    expect(replayed.objectives!['0,0'].holdProgress).toBe(
      liveObjectives['0,0'].holdProgress,
    );
    expect(liveObjectives['0,0'].holdProgress).toBe(3);
  });

  it('seeds the objective map from the GameCreated event', () => {
    const objectives = { '0,0': marker() };
    const created = createGameCreatedEvent({
      gameId: 'g',
      config: {
        mapRadius: 5,
        turnLimit: 10,
        victoryConditions: [],
        optionalRules: [],
      },
      units: [],
      objectives,
    });
    const replayed = deriveState('g', [created]);
    expect(replayed.objectives).toBeDefined();
    expect(replayed.objectives!['0,0'].id).toBe('objective-1');
  });

  it('leaves objectives undefined for a markerless GameCreated event', () => {
    const created = createGameCreatedEvent({
      gameId: 'g',
      config: {
        mapRadius: 5,
        turnLimit: 10,
        victoryConditions: [],
        optionalRules: [],
      },
      units: [],
    });
    const replayed = deriveState('g', [created]);
    expect(replayed.objectives).toBeUndefined();
  });
});
