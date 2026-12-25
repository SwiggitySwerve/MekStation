import {
  ActuatorType,
  DEFAULT_COMPONENT_DAMAGE,
  makeDiceRoller,
  buildDefaultCriticalSlotManifest,
  buildCriticalSlotManifest,
  checkTACTrigger,
  processTAC,
  getActuatorToHitModifier,
} from './criticalHitResolution.test-helpers';

describe('Through-Armor Critical', () => {
  describe('checkTACTrigger', () => {
    it('triggers on hit location roll of 2', () => {
      expect(checkTACTrigger(2, 'front')).toBe('center_torso');
    });

    it('does not trigger on other rolls', () => {
      for (let i = 3; i <= 12; i++) {
        expect(checkTACTrigger(i, 'front')).toBeNull();
      }
    });

    it('front/rear → center torso', () => {
      expect(checkTACTrigger(2, 'front')).toBe('center_torso');
      expect(checkTACTrigger(2, 'rear')).toBe('center_torso');
    });

    it('left → left torso', () => {
      expect(checkTACTrigger(2, 'left')).toBe('left_torso');
    });

    it('right → right torso', () => {
      expect(checkTACTrigger(2, 'right')).toBe('right_torso');
    });
  });

  describe('processTAC', () => {
    it('applies one critical on the TAC location', () => {
      const roller = makeDiceRoller([4, 4, 1]);
      const manifest = buildDefaultCriticalSlotManifest();
      const result = processTAC(
        'unit-1',
        'center_torso',
        manifest,
        DEFAULT_COMPONENT_DAMAGE,
        roller,
      );

      expect(result.hits.length).toBe(1);
    });

    it.each([
      [3, 4, 0],
      [4, 5, 1],
      [5, 6, 2],
      [6, 6, 3],
    ])('rolls %i and %i for %i criticals', (first, second, count) => {
      const roller = makeDiceRoller([first, second, 1, 1, 1, 2, 1, 3]);
      const result = processTAC(
        'unit-1',
        'center_torso',
        buildDefaultCriticalSlotManifest(),
        DEFAULT_COMPONENT_DAMAGE,
        roller,
      );

      expect(result.hits).toHaveLength(count);
    });

    it('takes a limb off on a 12', () => {
      const result = processTAC(
        'unit-1',
        'left_arm',
        buildDefaultCriticalSlotManifest(),
        DEFAULT_COMPONENT_DAMAGE,
        makeDiceRoller([6, 6]),
      );

      expect(result.locationBlownOff).toBe(true);
    });

    it('passes edge_when_explosion options through TAC critical selection', () => {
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
      const roller = makeDiceRoller([4, 4, 1, 1, 1, 2]);

      const result = processTAC(
        'unit-1',
        'right_torso',
        manifest,
        DEFAULT_COMPONENT_DAMAGE,
        roller,
        undefined,
        {
          pilotAbilities: ['edge_when_explosion'],
          edgePointsRemaining: 1,
          turn: 3,
          unitId: 'unit-1',
        },
      );

      expect(result.edgePointsRemaining).toBe(0);
      expect(result.hits).toHaveLength(1);
      expect(result.hits[0].slot.componentType).toBe('heat_sink');
      expect(result.events).toContainEqual(
        expect.objectContaining({
          type: 'critical_hit_resolved',
          payload: expect.objectContaining({
            componentType: 'heat_sink',
            edgePointsRemaining: 0,
          }),
        }),
      );
    });
  });
});

describe('actuator helper functions', () => {
  describe('getActuatorToHitModifier', () => {
    it('returns correct modifiers for all 8 types', () => {
      expect(getActuatorToHitModifier(ActuatorType.SHOULDER)).toBe(4);
      expect(getActuatorToHitModifier(ActuatorType.UPPER_ARM)).toBe(1);
      expect(getActuatorToHitModifier(ActuatorType.LOWER_ARM)).toBe(1);
      expect(getActuatorToHitModifier(ActuatorType.HAND)).toBe(1);
      expect(getActuatorToHitModifier(ActuatorType.HIP)).toBe(0);
      expect(getActuatorToHitModifier(ActuatorType.UPPER_LEG)).toBe(2);
      expect(getActuatorToHitModifier(ActuatorType.LOWER_LEG)).toBe(2);
      expect(getActuatorToHitModifier(ActuatorType.FOOT)).toBe(1);
    });
  });
});
