/**
 * `createGameEvent` envelopes: `side` from the `actorId` prefix, and
 * `replaySource`. No test here has an `opponent-` actor.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IDamageAppliedPayload,
  type ITurnStartedPayload,
} from '@/types/gameplay';

import { createGameEvent } from '../utils';

describe('createGameEvent — side denormalization', () => {
  const baseDamagePayload: IDamageAppliedPayload = {
    unitId: 'player-1',
    location: 'center_torso',
    damage: 5,
    armorRemaining: 15,
    structureRemaining: 10,
    locationDestroyed: false,
    sourceUnitId: 'opponent-2',
  };

  it('omits side when actorId has no canonical prefix', () => {
    const event = createGameEvent(
      'game-1',
      3,
      GameEventType.DamageApplied,
      1,
      GamePhase.WeaponAttack,
      { ...baseDamagePayload, unitId: 'fixture-99' },
      'fixture-99',
    );

    expect(event.side).toBeUndefined();
    expect(event.actorId).toBe('fixture-99');
  });

  it('preserves the rest of the envelope (id / sequence / type / turn / phase / payload)', () => {
    const event = createGameEvent(
      'game-7',
      42,
      GameEventType.DamageApplied,
      3,
      GamePhase.PhysicalAttack,
      baseDamagePayload,
      'player-1',
    );

    expect(event.id).toBe('game-7-evt-42');
    expect(event.gameId).toBe('game-7');
    expect(event.sequence).toBe(42);
    expect(event.type).toBe(GameEventType.DamageApplied);
    expect(event.turn).toBe(3);
    expect(event.phase).toBe(GamePhase.PhysicalAttack);
    expect(event.payload).toEqual(baseDamagePayload);
    expect(event.side).toBe(GameSide.Player);
    // ISO-8601 timestamp parses as a valid date.
    expect(Number.isFinite(Date.parse(event.timestamp))).toBe(true);
  });
});

describe('createGameEvent — replaySource discriminator', () => {
  const turnStarted: ITurnStartedPayload = {};

  it('omits replaySource when not provided (legacy callers / back-compat)', () => {
    const event = createGameEvent(
      'legacy-1',
      0,
      GameEventType.TurnStarted,
      1,
      GamePhase.Initiative,
      turnStarted,
      // no actorId, no replaySource
    );

    expect(event.replaySource).toBeUndefined();
    // Contract: JSON.stringify omits undefined properties so the field
    // does not appear in serialized event-log lines.
    expect(JSON.stringify(event)).not.toContain('"replaySource"');
  });
});
