import {
  GameSide,
  getGameCreatedPayload,
  getGameEndedPayload,
  getAttackResolvedPayload,
  createGameCreatedEvent,
  createGameStartedEvent,
  createGameEndedEvent,
  createAttackResolvedEvent,
} from './eventPayloads.test-helpers';

// =============================================================================
// Payload Extractor Tests
// =============================================================================

describe('getGameCreatedPayload', () => {
  it('should extract payload from GameCreated event', () => {
    const event = createGameCreatedEvent();
    const payload = getGameCreatedPayload(event);

    expect(payload).not.toBeNull();
    expect(payload?.config.mapRadius).toBe(10);
    expect(payload?.units.length).toBe(1);
    expect(payload?.units[0].name).toBe('Test Mech');
  });

  it('should return null for non-GameCreated event', () => {
    const event = createGameStartedEvent();
    const payload = getGameCreatedPayload(event);

    expect(payload).toBeNull();
  });
});

describe('getGameEndedPayload', () => {
  it('should extract payload from GameEnded event', () => {
    const event = createGameEndedEvent();
    const payload = getGameEndedPayload(event);

    expect(payload).not.toBeNull();
    expect(payload?.winner).toBe(GameSide.Player);
    expect(payload?.reason).toBe('destruction');
  });

  it('should return null for non-GameEnded event', () => {
    const event = createGameStartedEvent();
    const payload = getGameEndedPayload(event);

    expect(payload).toBeNull();
  });
});

describe('getAttackResolvedPayload', () => {
  it('should extract payload from AttackResolved event', () => {
    const event = createAttackResolvedEvent();
    const payload = getAttackResolvedPayload(event);

    expect(payload).not.toBeNull();
    expect(payload?.attackerId).toBe('unit-1');
    expect(payload?.targetId).toBe('unit-2');
    expect(payload?.weaponId).toBe('weapon-1');
    expect(payload?.roll).toBe(9);
    expect(payload?.hit).toBe(true);
    expect(payload?.location).toBe('center_torso');
    expect(payload?.damage).toBe(10);
  });

  it('should return null for non-AttackResolved event', () => {
    const event = createGameStartedEvent();
    const payload = getAttackResolvedPayload(event);

    expect(payload).toBeNull();
  });
});
