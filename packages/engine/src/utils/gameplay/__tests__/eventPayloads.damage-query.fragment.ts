import {
  getDamageAppliedPayload,
  getUnitDestroyedPayload,
  createGameStartedEvent,
  createDamageAppliedEvent,
  createUnitDestroyedEvent,
} from './eventPayloads.test-helpers';
describe('getDamageAppliedPayload', () => {
  it('should extract payload from DamageApplied event', () => {
    const event = createDamageAppliedEvent();
    const payload = getDamageAppliedPayload(event);

    expect(payload).not.toBeNull();
    expect(payload?.unitId).toBe('unit-2');
    expect(payload?.location).toBe('center_torso');
    expect(payload?.damage).toBe(10);
    expect(payload?.armorRemaining).toBe(10);
    expect(payload?.structureRemaining).toBe(16);
    expect(payload?.locationDestroyed).toBe(false);
  });

  it('should return null for non-DamageApplied event', () => {
    const event = createGameStartedEvent();
    const payload = getDamageAppliedPayload(event);

    expect(payload).toBeNull();
  });
});

describe('getUnitDestroyedPayload', () => {
  it('should extract payload from UnitDestroyed event', () => {
    const event = createUnitDestroyedEvent();
    const payload = getUnitDestroyedPayload(event);

    expect(payload).not.toBeNull();
    expect(payload?.unitId).toBe('unit-2');
    expect(payload?.cause).toBe('damage');
  });

  it('should return null for non-UnitDestroyed event', () => {
    const event = createGameStartedEvent();
    const payload = getUnitDestroyedPayload(event);

    expect(payload).toBeNull();
  });
});
