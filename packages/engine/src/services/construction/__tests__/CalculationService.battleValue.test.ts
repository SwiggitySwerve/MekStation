/**
 * CalculationService Battle Value tests against the official equipment data.
 *
 * The registry is hydrated from the JSON files on disk, unlike
 * CalculationService.test.ts, which mocks it.
 */

import { CalculationService } from '@/services/construction/CalculationService';
import { IEditableMech } from '@/services/construction/editableMech.types';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import {
  calculateTMM,
  getDefensiveSpeedFactor,
} from '@/types/validation/BattleValue';

// Load real official equipment JSON from disk in jsdom so initialize()
// completes instead of failing fetch against an absent HTTP server.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

describe('CalculationService', () => {
  let service: CalculationService;

  // Heat reads need weapon data; calculateHeatProfile throws before the
  // registry hydrates instead of reporting a silent 0.
  beforeAll(async () => {
    expect(await getEquipmentRegistry().initialize()).toBe('ready');
  });

  beforeEach(() => {
    service = new CalculationService();
  });

  describe('calculateBattleValue', () => {
    // Base mech configuration for a 75-ton mech (similar to Marauder C)
    const createBaseMech = (
      overrides: Partial<IEditableMech> = {},
    ): IEditableMech => ({
      id: 'test-mech',
      chassis: 'Test',
      variant: 'T',
      tonnage: 75,
      techBase: TechBase.CLAN,
      engineType: EngineType.STANDARD,
      engineRating: 300,
      walkMP: 4,
      structureType: InternalStructureType.STANDARD,
      gyroType: GyroType.STANDARD,
      cockpitType: CockpitType.STANDARD,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        head: 9,
        centerTorso: 35,
        centerTorsoRear: 10,
        leftTorso: 24,
        leftTorsoRear: 8,
        rightTorso: 24,
        rightTorsoRear: 8,
        leftArm: 24,
        rightArm: 24,
        leftLeg: 24,
        rightLeg: 24,
      },
      heatSinkType: HeatSinkType.SINGLE,
      heatSinkCount: 12,
      equipment: [],
      isDirty: false,
      ...overrides,
    });

    it('should calculate BV consistently for the same mech', () => {
      const mech = createBaseMech({ equipment: [] });

      // Calculate BV multiple times
      const bv1 = service.calculateBattleValue(mech);
      const bv2 = service.calculateBattleValue(mech);
      const bv3 = service.calculateBattleValue(mech);

      // All calculations should return the same value
      expect(bv1).toBe(bv2);
      expect(bv2).toBe(bv3);
      expect(bv1).toBeGreaterThan(0);
    });

    it('should include gyro BV based on tonnage', () => {
      // Compare two mechs with same armor but different tonnage
      const lightMech = createBaseMech({
        tonnage: 20,
        engineRating: 120,
        equipment: [],
        armorAllocation: {
          head: 9,
          centerTorso: 10,
          centerTorsoRear: 5,
          leftTorso: 7,
          leftTorsoRear: 3,
          rightTorso: 7,
          rightTorsoRear: 3,
          leftArm: 6,
          rightArm: 6,
          leftLeg: 8,
          rightLeg: 8,
        },
      });

      const heavyMech = createBaseMech({
        tonnage: 70,
        engineRating: 280,
        equipment: [],
        armorAllocation: {
          head: 9,
          centerTorso: 10,
          centerTorsoRear: 5,
          leftTorso: 7,
          leftTorsoRear: 3,
          rightTorso: 7,
          rightTorsoRear: 3,
          leftArm: 6,
          rightArm: 6,
          leftLeg: 8,
          rightLeg: 8,
        },
      });

      const bvLight = service.calculateBattleValue(lightMech);
      const bvHeavy = service.calculateBattleValue(heavyMech);

      // Heavy mech should have higher BV due to:
      // - Higher gyro BV (70 × 0.5 = 35 vs 20 × 0.5 = 10)
      // - Higher structure BV
      // - Higher weight bonus (70 vs 20)
      expect(bvHeavy).toBeGreaterThan(bvLight);
    });
  });

  describe('TMM and Speed Factor', () => {
    it('should calculate TMM correctly for various movement profiles', () => {
      // Test various movement profiles
      expect(calculateTMM(2, 0)).toBe(0); // 0-2 hexes = TMM 0
      expect(calculateTMM(4, 0)).toBe(1); // 3-4 hexes = TMM 1
      expect(calculateTMM(6, 0)).toBe(2); // 5-6 hexes = TMM 2
      expect(calculateTMM(8, 0)).toBe(3); // 7-9 hexes = TMM 3
      expect(calculateTMM(12, 0)).toBe(4); // 10-17 hexes = TMM 4
      expect(calculateTMM(20, 0)).toBe(5); // 18-24 hexes = TMM 5
      expect(calculateTMM(30, 0)).toBe(6); // 25+ hexes = TMM 6
    });

    it('should use jump MP for TMM when better than run MP', () => {
      // Jump 8 is better than run 6, so TMM should be based on jump
      expect(calculateTMM(6, 8)).toBe(3); // Jump 8 = TMM 3
    });

    it('should return correct defensive speed factors', () => {
      // Defensive speed factors per MegaMekLab
      expect(getDefensiveSpeedFactor(2, 0)).toBe(1.0); // TMM 0
      expect(getDefensiveSpeedFactor(4, 0)).toBe(1.1); // TMM 1
      expect(getDefensiveSpeedFactor(6, 0)).toBe(1.2); // TMM 2
      expect(getDefensiveSpeedFactor(8, 0)).toBe(1.3); // TMM 3
    });

    // in battleValueCalculations.ts.
  });

  describe('Marauder C BV Calculation (MegaMekLab Reference)', () => {
    /**
     * MegaMekLab BV Breakdown for Marauder C:
     *
     * Defensive BV:
     *   Armor: 184 × 2.5 = 460
     *   Structure: 114 × 1.5 = 171
     *   Gyro: 75 × 0.5 = 37.5
     *   Defensive Speed Factor (TMM 2): 1.2
     *   Defensive BV: (460 + 171 + 37.5) × 1.2 = 802.2
     *
     * Offensive BV:
     *   Heat Efficiency: 6 + 19 - 2 (Run) = 23 available for weapons
     *   Weapons (sorted by BV, with incremental heat tracking):
     *     - Large Pulse Laser (LA): 265 (Heat: 10, Cumulative: 12) = 265
     *     - Large Pulse Laser (RA): 265 (Heat: 20, Cumulative: 22) = 530
     *     - Ultra AC/5: 122 (Heat: 22, Cumulative: 23) = 652
     *     - Medium Laser (LA): 46 (Heat: 25, Cumulative: 26) = 698
     *     - Medium Laser (RA): 46 × 0.5 (Overheat penalty) = 721
     *   Ammo: Ultra AC/5 Ammo = 15
     *   Weight Bonus: 75
     *   Offensive Speed Factor (TMM 2): 1.12
     *   Offensive BV: (721 + 15 + 75) × 1.12 = 908.32
     *
     * Total BV: 802.2 + 908.32 = 1710.52 → 1711
     */

    const createMarauderC = (): IEditableMech => ({
      id: 'marauder-c',
      chassis: 'Marauder',
      variant: 'C',
      tonnage: 75,
      techBase: TechBase.CLAN,
      engineType: EngineType.STANDARD,
      engineRating: 300,
      walkMP: 4,
      structureType: InternalStructureType.STANDARD,
      gyroType: GyroType.STANDARD,
      cockpitType: CockpitType.STANDARD,
      armorType: ArmorTypeEnum.STANDARD,
      // Total armor: 184 points (per MegaMekLab)
      armorAllocation: {
        head: 9,
        centerTorso: 35,
        centerTorsoRear: 10,
        leftTorso: 24,
        leftTorsoRear: 8,
        rightTorso: 24,
        rightTorsoRear: 8,
        leftArm: 24,
        rightArm: 24,
        leftLeg: 9, // Reduced to match 184 total
        rightLeg: 9, // Reduced to match 184 total
      },
      heatSinkType: HeatSinkType.SINGLE,
      heatSinkCount: 19,
      equipment: [
        {
          equipmentId: 'clan-large-pulse-laser',
          location: 'LEFT_ARM',
          slotIndex: 0,
        },
        { equipmentId: 'medium-laser', location: 'LEFT_ARM', slotIndex: 2 },
        {
          equipmentId: 'clan-large-pulse-laser',
          location: 'RIGHT_ARM',
          slotIndex: 0,
        },
        { equipmentId: 'medium-laser', location: 'RIGHT_ARM', slotIndex: 2 },
        { equipmentId: 'clan-uac-5', location: 'RIGHT_TORSO', slotIndex: 0 },
        { equipmentId: 'uac-5-ammo', location: 'LEFT_TORSO', slotIndex: 0 },
      ],
      isDirty: false,
    });

    it('should calculate BV for mech without equipment (defensive only)', () => {
      const mechNoEquipment: IEditableMech = {
        ...createMarauderC(),
        equipment: [], // No weapons/ammo
      };
      const bv = service.calculateBattleValue(mechNoEquipment);

      // Defensive BV only (no weapons):
      // Armor: 184 × 2.5 = 460
      // Structure: 114 × 1.5 = 171
      // Gyro: 75 × 0.5 = 37.5
      // Defensive speed factor (TMM 2): 1.2
      // Defensive BV: 668.5 × 1.2 = 802.2
      //
      // Offensive BV (weight bonus only, no weapons):
      // Weight: 75
      // Offensive speed factor: 1.12
      // Offensive BV: 75 × 1.12 = 84
      //
      // Total: 802.2 + 84 = 886.2 → 886
      expect(bv).toBe(886);
    });
  });
});
