/**
 * CalculationService Tests
 *
 * Tests for mech calculation service covering battle value and heat profiles,
 * the jump jet count, and construction weight rules.
 */

import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { calculateHeatSinkWeight } from '@/utils/construction/heatSinkCalculations';

import type {
  IEditableMech,
  IArmorAllocation,
  IEquipmentSlot,
} from '../editableMech.types';

import {
  type CalculationService,
  getCalculationService,
  _resetCalculationService,
} from '../CalculationService';
import { extractJumpMP } from '../CalculationService.calculations';

// =============================================================================
// Mock Equipment Registry
// =============================================================================

const mockEquipment: Map<
  string,
  { battleValue?: number; heat?: number; cost?: number; category?: string }
> = new Map([
  [
    'medium-laser',
    { battleValue: 46, heat: 3, cost: 40000, category: 'Energy' },
  ],
  [
    'large-laser',
    { battleValue: 123, heat: 8, cost: 100000, category: 'Energy' },
  ],
  ['ppc', { battleValue: 176, heat: 10, cost: 200000, category: 'Energy' }],
  ['jump-jet', { battleValue: 0, heat: 0, cost: 50000, category: 'Movement' }],
  [
    'jump-jet-light',
    { battleValue: 0, heat: 0, cost: 25000, category: 'Movement' },
  ],
  [
    'improved-jump-jet',
    { battleValue: 0, heat: 0, cost: 75000, category: 'Movement' },
  ],
  [
    'ammo-lrm-10',
    { battleValue: 11, heat: 0, cost: 30000, category: 'Ammunition' },
  ],
  [
    'ammo-ac-10',
    { battleValue: 8, heat: 0, cost: 12000, category: 'Ammunition' },
  ],
  ['heat-sink', { battleValue: 0, heat: 0, cost: 2000, category: 'Heat Sink' }],
]);

let mockRegistryReady = true;
const mockInitialize = jest.fn().mockResolvedValue('ready');

jest.mock('@/services/equipment/EquipmentRegistry', () => ({
  getEquipmentRegistry: () => ({
    isReady: () => mockRegistryReady,
    getError: () => null,
    initialize: mockInitialize,
    lookup: (id: string) => {
      const equipment = mockEquipment.get(id.toLowerCase());
      if (equipment) {
        return { found: true, equipment, category: equipment.category };
      }
      return { found: false, equipment: null, category: null };
    },
  }),
}));

// =============================================================================
// Test Fixtures
// =============================================================================

/**
 * Create a standard armor allocation for testing
 */
function createArmorAllocation(
  overrides: Partial<IArmorAllocation> = {},
): IArmorAllocation {
  return {
    head: 9,
    centerTorso: 30,
    centerTorsoRear: 10,
    leftTorso: 20,
    leftTorsoRear: 8,
    rightTorso: 20,
    rightTorsoRear: 8,
    leftArm: 16,
    rightArm: 16,
    leftLeg: 20,
    rightLeg: 20,
    ...overrides,
  };
}

/**
 * Create a basic editable mech for testing
 */
function createTestMech(overrides: Partial<IEditableMech> = {}): IEditableMech {
  return {
    id: 'test-mech-001',
    chassis: 'Atlas',
    variant: 'AS7-D',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    engineType: EngineType.STANDARD,
    engineRating: 300,
    walkMP: 3,
    structureType: InternalStructureType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: createArmorAllocation(),
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    equipment: [],
    isDirty: false,
    ...overrides,
  };
}

/**
 * Create equipment slots for testing
 */
function createEquipmentSlot(
  equipmentId: string,
  location: string = 'rightArm',
  slotIndex: number = 0,
): IEquipmentSlot {
  return { equipmentId, location, slotIndex };
}

// =============================================================================
// Test Suite
// =============================================================================

describe('CalculationService', () => {
  let service: CalculationService;

  beforeEach(() => {
    _resetCalculationService();
    service = getCalculationService();
    mockRegistryReady = true;
    mockInitialize.mockClear();
  });

  afterEach(() => {
    _resetCalculationService();
  });

  // ===========================================================================
  // Singleton Pattern Tests
  // ===========================================================================

  describe('singleton pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = getCalculationService();
      const instance2 = getCalculationService();
      expect(instance1).toBe(instance2);
    });

    it('should create a new instance after reset', () => {
      const instance1 = getCalculationService();
      _resetCalculationService();
      const instance2 = getCalculationService();
      expect(instance1).not.toBe(instance2);
    });
  });

  // ===========================================================================
  // Construction weight rules
  // ===========================================================================

  describe('construction weights at rating 300', () => {
    // Rating 300: Standard fusion 19.0 t (MegaMek 48fcb2f64 Engine.java:409 table);
    // XL /2 -> 9.5 t, XXL /3 -> 6.5 t after the half-ton ceiling (Engine.java:416-423).
    it.each([
      [EngineType.XL_IS, -9.5],
      [EngineType.XL_CLAN, -9.5],
      [EngineType.XXL, -12.5],
    ])(
      'engine weight for %s at rating 300 follows Engine.java:416-423',
      (engineType, deltaFromStandard) => {
        expect(
          calculateEngineWeight(300, engineType) -
            calculateEngineWeight(300, EngineType.STANDARD),
        ).toBe(deltaFromStandard);
      },
    );

    // MegaMek 48fcb2f64 Engine.java:480-494, TestMek.java:276-291,
    // MiscType.java:6959-6962. Hold the engine fixed to isolate sink mass.
    it.each([
      [EngineType.STANDARD, HeatSinkType.SINGLE, 12, 2],
      [EngineType.STANDARD, HeatSinkType.COMPACT, 12, 3],
      [EngineType.FISSION, HeatSinkType.COMPACT, 7, 3],
      [EngineType.FUEL_CELL, HeatSinkType.SINGLE, 3, 2],
      [EngineType.ICE, HeatSinkType.SINGLE, 3, 3],
      [EngineType.ICE, HeatSinkType.COMPACT, 3, 4.5],
    ])(
      'charges %s for %s sinks at count %i',
      (engineType, heatSinkType, count, tons) => {
        const weight = (heatSinkCount: number) =>
          calculateHeatSinkWeight(heatSinkCount, heatSinkType, engineType);
        expect(weight(count) - weight(0)).toBe(tons);
      },
    );

    // Rating 300: base 3 t; XL /2, Compact x1.5, Heavy-Duty/Superheavy x2, None 0
    // (MegaMek 48fcb2f64 TestMek.java:249-263).
    it.each([
      [GyroType.XL, -1.5],
      [GyroType.COMPACT, 1.5],
      [GyroType.HEAVY_DUTY, 3],
      [GyroType.SUPERHEAVY, 3],
      [GyroType.NONE, -3],
    ])(
      'gyro weight for %s at rating 300 follows TestMek.java:249-263',
      (gyroType, deltaFromStandard) => {
        expect(
          calculateGyroWeight(300, gyroType) -
            calculateGyroWeight(300, GyroType.STANDARD),
        ).toBe(deltaFromStandard);
      },
    );
  });

  // ===========================================================================
  // calculateBattleValue Tests
  // ===========================================================================

  describe('calculateBattleValue', () => {
    it('should calculate BV for a basic mech without weapons', () => {
      const mech = createTestMech();
      const bv = service.calculateBattleValue(mech);

      // BV should include defensive components and tonnage bonus
      expect(bv).toBeGreaterThan(0);
      expect(Number.isInteger(bv)).toBe(true);
    });

    it('should increase BV with more armor', () => {
      const lightArmor = createArmorAllocation({
        head: 5,
        centerTorso: 15,
        centerTorsoRear: 5,
        leftTorso: 10,
        leftTorsoRear: 4,
        rightTorso: 10,
        rightTorsoRear: 4,
        leftArm: 8,
        rightArm: 8,
        leftLeg: 10,
        rightLeg: 10,
      });
      const heavyArmor = createArmorAllocation();

      const lightMech = createTestMech({ armorAllocation: lightArmor });
      const heavyMech = createTestMech({ armorAllocation: heavyArmor });

      const lightBV = service.calculateBattleValue(lightMech);
      const heavyBV = service.calculateBattleValue(heavyMech);

      expect(heavyBV).toBeGreaterThan(lightBV);
    });

    it('should include weapon BV in calculation', () => {
      const unarmedMech = createTestMech();
      const armedMech = createTestMech({
        equipment: [
          createEquipmentSlot('medium-laser', 'rightArm', 0),
          createEquipmentSlot('large-laser', 'leftArm', 0),
        ],
      });

      const unarmedBV = service.calculateBattleValue(unarmedMech);
      const armedBV = service.calculateBattleValue(armedMech);

      expect(armedBV).toBeGreaterThan(unarmedBV);
    });

    it('should apply heat penalty to weapons exceeding heat dissipation', () => {
      // Mech with single heat sinks (10 dissipation)
      const mech = createTestMech({
        heatSinkCount: 10,
        heatSinkType: HeatSinkType.SINGLE,
        equipment: [
          createEquipmentSlot('ppc', 'rightArm', 0), // 10 heat
          createEquipmentSlot('ppc', 'leftArm', 0), // 10 heat - should get penalty
        ],
      });

      const bv = service.calculateBattleValue(mech);

      // BV should still be positive and include weapons
      expect(bv).toBeGreaterThan(0);
    });

    it('should return 0 when registry is not ready', () => {
      mockRegistryReady = false;
      const mech = createTestMech({
        equipment: [createEquipmentSlot('medium-laser', 'rightArm', 0)],
      });
      const bv = service.calculateBattleValue(mech);

      // Defensive BV still calculated, but offensive weapons BV is 0
      expect(bv).toBeGreaterThanOrEqual(0);
    });

    it('should increase BV with higher movement', () => {
      const slowMech = createTestMech({ walkMP: 2, engineRating: 200 });
      const fastMech = createTestMech({ walkMP: 6, engineRating: 600 });

      const slowBV = service.calculateBattleValue(slowMech);
      const fastBV = service.calculateBattleValue(fastMech);

      expect(fastBV).toBeGreaterThan(slowBV);
    });

    it('should feed the BV engine the rounded-up run MP for odd walk MP', () => {
      const mech = createTestMech({
        walkMP: 5,
        engineRating: 500,
        equipment: [
          createEquipmentSlot('medium-laser', 'rightArm', 0),
          createEquipmentSlot('medium-laser', 'leftArm', 0),
        ],
      });
      // Walk 5 runs 8 (ceil of 7.5), not 7: with run MP 7 this mech scores 1175.
      expect(service.calculateBattleValue(mech)).toBe(1200);
    });

    it('should include ammo BV without heat penalty', () => {
      const mechWithAmmo = createTestMech({
        equipment: [
          createEquipmentSlot('ammo-lrm-10', 'leftTorso', 0),
          createEquipmentSlot('ammo-ac-10', 'rightTorso', 0),
        ],
      });

      const bv = service.calculateBattleValue(mechWithAmmo);
      expect(bv).toBeGreaterThan(0);
    });

    it('should handle double heat sinks for heat dissipation', () => {
      const singleHSMech = createTestMech({
        heatSinkType: HeatSinkType.SINGLE,
        heatSinkCount: 10,
        equipment: [
          createEquipmentSlot('ppc', 'rightArm', 0),
          createEquipmentSlot('ppc', 'leftArm', 0),
          createEquipmentSlot('ppc', 'rightTorso', 0),
        ],
      });
      const doubleHSMech = createTestMech({
        heatSinkType: HeatSinkType.DOUBLE_IS,
        heatSinkCount: 10,
        equipment: [
          createEquipmentSlot('ppc', 'rightArm', 0),
          createEquipmentSlot('ppc', 'leftArm', 0),
          createEquipmentSlot('ppc', 'rightTorso', 0),
        ],
      });

      const singleBV = service.calculateBattleValue(singleHSMech);
      const doubleBV = service.calculateBattleValue(doubleHSMech);

      // Double HS can dissipate more heat, so less penalty
      expect(doubleBV).toBeGreaterThan(singleBV);
    });
  });

  // ===========================================================================
  // calculateHeatProfile Tests
  // ===========================================================================

  describe('calculateHeatProfile', () => {
    it('should calculate heat dissipation for single heat sinks', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.SINGLE,
        heatSinkCount: 10,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatDissipated).toBe(10);
    });

    it('should calculate heat dissipation for double heat sinks', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.DOUBLE_IS,
        heatSinkCount: 10,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatDissipated).toBe(20);
    });

    it('should calculate heat dissipation for clan double heat sinks', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.DOUBLE_CLAN,
        heatSinkCount: 12,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatDissipated).toBe(24);
    });

    it('should calculate weapon heat generation', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('medium-laser', 'rightArm', 0), // 3 heat
          createEquipmentSlot('large-laser', 'leftArm', 0), // 8 heat
        ],
      });
      const profile = service.calculateHeatProfile(mech);

      // 3 + 8 + 2 (running) = 13
      expect(profile.heatGenerated).toBeGreaterThan(0);
      expect(profile.alphaStrikeHeat).toBe(11); // Just weapons, no movement
      expect(profile.movementHeat).toBe(2);
      expect(profile.movementMode).toBe('running');
      expect(profile.heatGenerated).toBe(13);
    });

    it('should include movement heat', () => {
      const mech = createTestMech({ equipment: [] });
      const profile = service.calculateHeatProfile(mech);

      // Running heat is 2
      expect(profile.heatGenerated).toBe(2);
    });

    it('should include jump heat when higher than running', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('jump-jet', 'rightTorso', 0),
          createEquipmentSlot('jump-jet', 'rightTorso', 1),
          createEquipmentSlot('jump-jet', 'leftTorso', 0),
          createEquipmentSlot('jump-jet', 'leftTorso', 1),
        ],
      });
      const profile = service.calculateHeatProfile(mech);

      // 4 jump jets = 4 jump heat, higher than 2 running heat
      expect(profile.heatGenerated).toBeGreaterThanOrEqual(4);
      expect(profile.movementHeat).toBe(4);
      expect(profile.movementMode).toBe('jumping');
      expect(profile.heatGenerated).toBe(
        profile.alphaStrikeHeat + profile.movementHeat,
      );
    });

    it('should calculate net heat correctly', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.SINGLE,
        heatSinkCount: 10,
        equipment: [
          createEquipmentSlot('ppc', 'rightArm', 0), // 10 heat
        ],
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.netHeat).toBe(
        profile.heatGenerated - profile.heatDissipated,
      );
    });

    it('refuses to report heat before the registry is ready', () => {
      // A silent heatGenerated: 0 reads as a real (cold) profile; the
      // caller gates on registry readiness and shows "unavailable" instead.
      mockRegistryReady = false;
      const mech = createTestMech({
        heatSinkCount: 10,
        equipment: [createEquipmentSlot('medium-laser', 'rightArm', 0)],
      });

      expect(() => service.calculateHeatProfile(mech)).toThrow(
        EquipmentRegistryNotReadyError,
      );
      expect(mockInitialize).toHaveBeenCalledTimes(1);
    });

    it('should handle improved jump jets', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('improved-jump-jet', 'rightTorso', 0),
          createEquipmentSlot('improved-jump-jet', 'leftTorso', 0),
        ],
      });
      const profile = service.calculateHeatProfile(mech);

      // Improved jump jets still count for jump MP
      expect(profile.heatGenerated).toBeGreaterThanOrEqual(2);
    });

    it('should report negative net heat when dissipation exceeds heat', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.DOUBLE_IS,
        heatSinkCount: 12,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.alphaStrikeHeat).toBe(0);
      expect(profile.heatGenerated).toBe(2);
      expect(profile.heatDissipated).toBe(24);
      expect(profile.netHeat).toBe(-22);
    });

    // MegaMek 48fcb2f64 Engine.java:747-752: a jump is at least 3 heat.
    it.each([1, 2])('gives a jump with %i jet(s) the 3-heat minimum', (n) => {
      const mech = createTestMech({
        equipment: Array.from({ length: n }, (_, i) =>
          createEquipmentSlot('jump-jet', 'leftTorso', i),
        ),
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.movementHeat).toBe(3);
      expect(profile.movementMode).toBe('jumping');
    });

    // Engine.java:747-751: an XXL engine doubles the jump heat, at least 6.
    it.each([
      [2, 6],
      [4, 8],
    ])('heats an XXL jump of %i for %i', (jets, heat) => {
      const mech = createTestMech({
        engineType: EngineType.XXL,
        equipment: Array.from({ length: jets }, (_, i) =>
          createEquipmentSlot('jump-jet', 'leftTorso', i),
        ),
      });
      expect(service.calculateHeatProfile(mech).movementHeat).toBe(heat);
    });

    // Mek.java:2049-2050: improved jets heat for half the jump MP, rounded up.
    it('halves the jump heat of improved jets, above the minimum', () => {
      const mech = createTestMech({
        equipment: Array.from({ length: 7 }, (_, i) =>
          createEquipmentSlot('improved-jump-jet', 'leftTorso', i),
        ),
      });

      expect(service.calculateHeatProfile(mech).movementHeat).toBe(4);
    });

    it('should generate 1 heat per jump jet above the running heat', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('jump-jet', 'leftTorso', 0),
          createEquipmentSlot('jump-jet', 'leftTorso', 1),
          createEquipmentSlot('jump-jet', 'rightTorso', 0),
          createEquipmentSlot('jump-jet', 'rightTorso', 1),
          createEquipmentSlot('jump-jet', 'centerTorso', 0),
        ],
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatGenerated).toBe(5);
      expect(profile.alphaStrikeHeat).toBe(0);
    });

    it('counts a Laser Heat Sink as dissipating 2', () => {
      const mech = createTestMech({
        heatSinkType: HeatSinkType.LASER,
        heatSinkCount: 10,
      });

      expect(service.calculateHeatProfile(mech).heatDissipated).toBe(20);
    });

    it('should handle legacy double heat sink string', () => {
      const mech = createTestMech({
        heatSinkType: 'double' as HeatSinkType,
        heatSinkCount: 10,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatDissipated).toBe(20);
    });
  });

  // ===========================================================================
  // extractJumpMP Tests
  // ===========================================================================

  describe('extractJumpMP', () => {
    it('should calculate jumpMP from jump jet count', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('jump-jet', 'rightTorso', 0),
          createEquipmentSlot('jump-jet', 'rightTorso', 1),
          createEquipmentSlot('jump-jet', 'leftTorso', 0),
        ],
      });

      expect(extractJumpMP(mech)).toBe(3);
    });

    it('should count all jump jet variants', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('jump-jet', 'rightTorso', 0),
          createEquipmentSlot('jump-jet-light', 'rightTorso', 1),
          createEquipmentSlot('improved-jump-jet', 'leftTorso', 0),
        ],
      });

      expect(extractJumpMP(mech)).toBe(3);
    });

    it('should handle empty equipment', () => {
      expect(extractJumpMP(createTestMech({ equipment: [] }))).toBe(0);
    });

    it('should not count non-jump-jet equipment as jump jets', () => {
      const mech = createTestMech({
        equipment: [
          createEquipmentSlot('medium-laser', 'rightArm', 0),
          createEquipmentSlot('ammo-lrm-10', 'leftTorso', 0),
          createEquipmentSlot('heat-sink', 'centerTorso', 0),
        ],
      });

      expect(extractJumpMP(mech)).toBe(0);
    });
  });

  // ===========================================================================
  // Edge Cases and Type Handling
  // ===========================================================================

  describe('edge cases', () => {
    it('should handle minimum tonnage (20)', () => {
      const mech = createTestMech({ tonnage: 20 });
      const bv = service.calculateBattleValue(mech);

      expect(bv).toBeGreaterThan(0);
    });

    it('should handle unknown equipment gracefully', () => {
      const mech = createTestMech({
        equipment: [createEquipmentSlot('unknown-weapon-xyz', 'rightArm', 0)],
      });

      // Should not throw
      expect(() => service.calculateBattleValue(mech)).not.toThrow();
      expect(() => service.calculateHeatProfile(mech)).not.toThrow();
    });

    it('should handle high heat sink counts', () => {
      const mech = createTestMech({
        heatSinkCount: 30,
        heatSinkType: HeatSinkType.DOUBLE_IS,
      });
      const profile = service.calculateHeatProfile(mech);

      expect(profile.heatDissipated).toBe(60);
    });
  });
});
