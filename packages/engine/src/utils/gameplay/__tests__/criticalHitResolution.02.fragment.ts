import {
  ActuatorType,
  CriticalEffectType,
  DEFAULT_COMPONENT_DAMAGE,
  buildDefaultCriticalSlotManifest,
  applyCriticalHitEffect,
} from './criticalHitResolution.test-helpers';

describe('cockpit critical effects', () => {
  it('cockpit hit kills pilot and destroys unit', () => {
    const manifest = buildDefaultCriticalSlotManifest();
    const cockpitSlot = manifest.head[2]; // Cockpit
    const result = applyCriticalHitEffect(
      cockpitSlot,
      'unit-1',
      'head',
      DEFAULT_COMPONENT_DAMAGE,
    );

    expect(result.updatedComponentDamage.cockpitHit).toBe(true);
    expect(result.effect.type).toBe(CriticalEffectType.CockpitHit);

    const pilotEvent = result.events.find((e) => e.type === 'pilot_hit');
    expect(pilotEvent).toBeDefined();
    expect(pilotEvent!.payload.wounds).toBe(6);

    const destroyEvent = result.events.find((e) => e.type === 'unit_destroyed');
    expect(destroyEvent).toBeDefined();
    expect(destroyEvent!.payload.cause).toBe('pilot_death');
  });
});

describe('sensor critical effects', () => {
  it('first sensor hit sets sensorHits to 1', () => {
    const manifest = buildDefaultCriticalSlotManifest();
    const sensorSlot = manifest.head[1]; // Sensors
    const result = applyCriticalHitEffect(
      sensorSlot,
      'unit-1',
      'head',
      DEFAULT_COMPONENT_DAMAGE,
    );

    expect(result.updatedComponentDamage.sensorHits).toBe(1);
    expect(result.effect.type).toBe(CriticalEffectType.SensorHit);
  });

  it('second sensor hit sets sensorHits to 2', () => {
    const manifest = buildDefaultCriticalSlotManifest();
    const sensorSlot = manifest.head[1];
    const dmg = { ...DEFAULT_COMPONENT_DAMAGE, sensorHits: 1 };
    const result = applyCriticalHitEffect(sensorSlot, 'unit-1', 'head', dmg);

    expect(result.updatedComponentDamage.sensorHits).toBe(2);
  });
});

describe('actuator critical effects', () => {
  const manifest = buildDefaultCriticalSlotManifest();

  describe('arm actuators', () => {
    it.each([
      ['shoulder: records the hit', 0, ActuatorType.SHOULDER],
      ['upper arm: records the hit', 1, ActuatorType.UPPER_ARM],
      ['lower arm: records the hit', 2, ActuatorType.LOWER_ARM],
      ['hand: records the hit', 3, ActuatorType.HAND],
    ])('%s', (_name, index, actuator) => {
      const result = applyCriticalHitEffect(
        manifest.left_arm[index],
        'unit-1',
        'left_arm',
        DEFAULT_COMPONENT_DAMAGE,
      );

      if (actuator === ActuatorType.SHOULDER) {
        expect(result.effect.type).toBe(CriticalEffectType.ActuatorHit);
      }
      expect(result.updatedComponentDamage.actuators[actuator]).toBe(true);
    });
  });

  describe('leg actuators', () => {
    it.each([
      ['hip: triggers PSR', 0, ActuatorType.HIP],
      ['upper leg: records the hit, triggers PSR', 1, ActuatorType.UPPER_LEG],
      ['lower leg: records the hit, triggers PSR', 2, ActuatorType.LOWER_LEG],
      ['foot: records the hit, triggers PSR', 3, ActuatorType.FOOT],
    ])('%s', (_name, index, actuator) => {
      const result = applyCriticalHitEffect(
        manifest.left_leg[index],
        'unit-1',
        'left_leg',
        DEFAULT_COMPONENT_DAMAGE,
      );

      expect(result.updatedComponentDamage.actuators[actuator]).toBe(true);
      if (actuator === ActuatorType.UPPER_LEG) {
        expect(
          result.updatedComponentDamage.actuatorsByLocation?.left_leg?.[
            actuator
          ],
        ).toBe(true);
      }

      const psrEvent = result.events.find((e) => e.type === 'psr_triggered');
      expect(psrEvent).toBeDefined();
    });
  });
});
