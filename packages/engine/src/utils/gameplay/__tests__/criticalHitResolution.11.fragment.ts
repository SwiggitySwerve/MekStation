import {
  CriticalEffectType,
  DEFAULT_COMPONENT_DAMAGE,
  makeDiceRoller,
  buildDefaultCriticalSlotManifest,
  buildCriticalSlotManifest,
  resolveCriticalHits,
  applyCriticalHitEffect,
} from './criticalHitResolution.test-helpers';

describe('equipment slots in manifest', () => {
  it('spends edge_when_explosion to avoid a represented equipment explosion critical', () => {
    const manifest = buildCriticalSlotManifest({
      right_torso: [
        {
          slotIndex: 0,
          componentType: 'equipment',
          componentName: 'PPC Capacitor',
          destroyed: false,
          explosionDamage: 15,
        },
        {
          slotIndex: 1,
          componentType: 'heat_sink',
          componentName: 'Heat Sink',
          destroyed: false,
        },
      ],
    });
    const roller = makeDiceRoller([1, 1, 1, 2]);

    const result = resolveCriticalHits(
      'unit-1',
      'right_torso',
      manifest,
      DEFAULT_COMPONENT_DAMAGE,
      roller,
      1,
      {
        target: { armor: {} },
        pilotAbilities: ['edge_when_explosion'],
        edgePointsRemaining: 1,
        turn: 3,
      },
    );

    expect(result.edgePointsRemaining).toBe(0);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].slot.componentType).toBe('heat_sink');
    expect(result.updatedManifest.right_torso).toEqual([
      expect.objectContaining({
        componentName: 'PPC Capacitor',
        destroyed: false,
      }),
      expect.objectContaining({ componentName: 'Heat Sink', destroyed: true }),
    ]);
  });

  it('does not spend edge_when_explosion when the pilot lacks the trigger', () => {
    const manifest = buildCriticalSlotManifest({
      right_torso: [
        {
          slotIndex: 0,
          componentType: 'ammo',
          componentName: 'AC/20 Ammo',
          destroyed: false,
        },
        {
          slotIndex: 1,
          componentType: 'heat_sink',
          componentName: 'Heat Sink',
          destroyed: false,
        },
      ],
    });
    const roller = makeDiceRoller([1, 1]);

    const result = resolveCriticalHits(
      'unit-1',
      'right_torso',
      manifest,
      DEFAULT_COMPONENT_DAMAGE,
      roller,
      1,
      {
        target: { armor: {} },
        pilotAbilities: [],
        edgePointsRemaining: 1,
        turn: 3,
      },
    );

    expect(result.edgePointsRemaining).toBe(1);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].slot.componentType).toBe('ammo');
  });

  it('does not spend edge_when_explosion when no alternate slot is hittable', () => {
    const manifest = buildCriticalSlotManifest({
      right_torso: [
        {
          slotIndex: 0,
          componentType: 'ammo',
          componentName: 'AC/20 Ammo',
          destroyed: false,
        },
      ],
    });
    const roller = makeDiceRoller([1, 1]);

    const result = resolveCriticalHits(
      'unit-1',
      'right_torso',
      manifest,
      DEFAULT_COMPONENT_DAMAGE,
      roller,
      1,
      {
        target: { armor: {} },
        pilotAbilities: ['edge_when_explosion'],
        edgePointsRemaining: 1,
        turn: 3,
      },
    );

    expect(result.edgePointsRemaining).toBe(1);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].slot.componentType).toBe('ammo');
  });
});

describe('life support critical effects', () => {
  it('increments lifeSupport count', () => {
    const manifest = buildDefaultCriticalSlotManifest();
    const lsSlot = manifest.head[0]; // Life Support
    const result = applyCriticalHitEffect(
      lsSlot,
      'unit-1',
      'head',
      DEFAULT_COMPONENT_DAMAGE,
    );

    expect(result.updatedComponentDamage.lifeSupport).toBe(1);
    expect(result.effect.type).toBe(CriticalEffectType.LifeSupportHit);
  });

  it('second hit sets lifeSupport to 2', () => {
    const manifest = buildDefaultCriticalSlotManifest();
    const lsSlot = manifest.head[0];
    const dmg = { ...DEFAULT_COMPONENT_DAMAGE, lifeSupport: 1 };
    const result = applyCriticalHitEffect(lsSlot, 'unit-1', 'head', dmg);

    expect(result.updatedComponentDamage.lifeSupport).toBe(2);
  });
});
