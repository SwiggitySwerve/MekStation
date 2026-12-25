/**
 * Event Payloads Tests
 *
 * Tests for type-safe event payload extractors.
 */

import {
  type IGameEvent,
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay';

import {
  getGameCreatedPayload,
  getGameEndedPayload,
  getAttackResolvedPayload,
  getDamageAppliedPayload,
  getUnitDestroyedPayload,
} from '../eventPayloads';

// =============================================================================
// Test Fixtures
// =============================================================================

function createBaseEvent(overrides: Partial<IGameEvent> = {}): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2025-01-01T00:00:00Z',
    type: GameEventType.GameCreated,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: {},
    ...overrides,
  };
}

function createGameCreatedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.GameCreated,
    payload: {
      config: {
        mapRadius: 10,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [
        {
          id: 'unit-1',
          name: 'Test Mech',
          side: GameSide.Player,
          unitRef: 'mech-ref-1',
          pilotRef: 'pilot-ref-1',
          gunnery: 4,
          piloting: 5,
        },
      ],
    },
  });
}

function createGameStartedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.GameStarted,
    payload: {
      firstSide: GameSide.Player,
    },
  });
}

function createGameEndedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.GameEnded,
    payload: {
      winner: GameSide.Player,
      reason: 'destruction',
    },
  });
}

function createAttackResolvedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.AttackResolved,
    actorId: 'unit-1',
    payload: {
      attackerId: 'unit-1',
      targetId: 'unit-2',
      weaponId: 'weapon-1',
      roll: 9,
      toHitNumber: 7,
      hit: true,
      location: 'center_torso',
      damage: 10,
    },
  });
}

function createDamageAppliedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.DamageApplied,
    payload: {
      unitId: 'unit-2',
      location: 'center_torso',
      damage: 10,
      armorRemaining: 10,
      structureRemaining: 16,
      locationDestroyed: false,
    },
  });
}

function createUnitDestroyedEvent(): IGameEvent {
  return createBaseEvent({
    type: GameEventType.UnitDestroyed,
    payload: {
      unitId: 'unit-2',
      cause: 'damage',
    },
  });
}

export {
  GameEventType,
  GamePhase,
  GameSide,
  getGameCreatedPayload,
  getGameEndedPayload,
  getAttackResolvedPayload,
  getDamageAppliedPayload,
  getUnitDestroyedPayload,
  createBaseEvent,
  createGameCreatedEvent,
  createGameStartedEvent,
  createGameEndedEvent,
  createAttackResolvedEvent,
  createDamageAppliedEvent,
  createUnitDestroyedEvent,
};
export type { IGameEvent };
