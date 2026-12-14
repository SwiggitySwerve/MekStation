/**
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 defensive BV floor:
 * - HeatTrackingBVCalculator.java:65-70 floors defensiveValue to 1 after
 *   explosive penalties and before typeModifier / defensiveFactor scaling.
 * - MekBVCalculator.java:269 always invokes super.processExplosiveEquipment().
 * - AeroBVCalculator.java:114 invokes super.processExplosiveEquipment() for
 *   ASF, Conventional Fighter, Fixed-Wing Support, and Small Craft.
 * - LargeAeroBVCalculator.java:145-146 overrides processExplosiveEquipment()
 *   empty: DropShip, JumpShip, WarShip, and SpaceStation have neither
 *   explosive penalties nor a minimum-1 defensive floor.
 * - Corrupt/empty (<= 0 structure/SI or pool) and non-finite inputs must not
 *   be silently legitimized as BV = 1.
 */
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  calculateAerospaceBV,
  calculateAerospaceDefensiveBV,
  type IAerospaceBVInput,
} from '../aerospace/aerospaceBV';
import { calculateMountedAerospaceExplosivePenalty } from '../aerospace/aerospaceBVEquipment';
import { calculateDefensiveBV } from '../battleValueDefensive';
import { calculateTotalBV, getBVBreakdown } from '../battleValueTotals';
import { calculateUnitBV, type UnitData } from '../bvAdapter';
import { calculateUnitBV as calculateMechBVDirect } from '../mechBV/calculator';

const minimalMech: UnitData = {
  id: 'floor-min-mech-20t',
  unitType: 'BattleMech',
  tonnage: 20,
  engine: { type: 'FUSION', rating: 20 },
  armor: {
    type: 'STANDARD',
    allocation: {
      HEAD: 0,
      CENTER_TORSO: { front: 0, rear: 0 },
      LEFT_TORSO: { front: 0, rear: 0 },
      RIGHT_TORSO: { front: 0, rear: 0 },
      LEFT_ARM: 0,
      RIGHT_ARM: 0,
      LEFT_LEG: 0,
      RIGHT_LEG: 0,
    },
  },
  heatSinks: { type: 'SINGLE', count: 10 },
  movement: { walk: 1, jump: 0 },
  equipment: [],
};

const ammoBombMech: UnitData = {
  ...minimalMech,
  id: 'floor-ammo-bomb-20t',
  equipment: [
    { id: 'is-ammo-lrm-5', location: 'LEFT_TORSO' },
    { id: 'is-ammo-lrm-5', location: 'LEFT_TORSO' },
    { id: 'is-ammo-lrm-5', location: 'RIGHT_TORSO' },
    { id: 'is-ammo-lrm-5', location: 'RIGHT_TORSO' },
    { id: 'is-ammo-lrm-5', location: 'CENTER_TORSO' },
  ],
  criticalSlots: {
    LEFT_TORSO: ['ISLRM5 Ammo', 'ISLRM5 Ammo'],
    RIGHT_TORSO: ['ISLRM5 Ammo', 'ISLRM5 Ammo'],
    CENTER_TORSO: ['ISLRM5 Ammo'],
  },
};

const baseAero: IAerospaceBVInput = {
  techBase: 'INNER_SPHERE',
  subType: AerospaceSubType.AEROSPACE_FIGHTER,
  tonnage: 25,
  structuralIntegrity: 1,
  safeThrust: 0,
  maxThrust: 0,
  armorType: 'standard',
  totalArmorPoints: 0,
  equipment: [],
};

describe('HeatTrackingBVCalculator defensive floor (MegaMek 48fcb2f64)', () => {
  describe('BattleMech (MekBVCalculator.java:269 -> HeatTrackingBVCalculator.java:65-70)', () => {
    it('floors post-explosive defensive BV to 1 before TMM/stealth defensiveFactor', () => {
      // 20t, 33 IS, 0 armor => structureBV=49.5, gyroBV=10, pool=59.5; penalty=75 => -15.5 -> 1
      const slow = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 2,
        jumpMP: 0,
        explosivePenalties: 75,
      });
      expect(slow.armorBV).toBe(0);
      expect(slow.structureBV).toBe(49.5);
      expect(slow.gyroBV).toBe(10);
      expect(slow.defensiveFactor).toBe(1);
      expect(slow.totalDefensiveBV).toBe(1);

      // Floor must precede TMM scaling (runMP 6 => TMM 2 => factor 1.2)
      const fast = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 6,
        jumpMP: 0,
        explosivePenalties: 75,
      });
      expect(fast.defensiveFactor).toBe(1.2);
      expect(fast.totalDefensiveBV).toBeCloseTo(1.2, 10);

      // Floor must precede stealth TMM bonus (runMP 6 + stealth => TMM 4 => factor 1.4)
      const stealth = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 6,
        jumpMP: 0,
        explosivePenalties: 75,
        hasStealthArmor: true,
      });
      expect(stealth.defensiveFactor).toBe(1.4);
      expect(stealth.totalDefensiveBV).toBeCloseTo(1.4, 10);
    });

    it.each([
      [59.5, 1], // post-explosive 0 -> floored to 1
      [59, 1], // post-explosive 0.5 -> floored to 1
      [58.5, 1], // post-explosive 1.0 -> exact boundary 1
      [58, 1.5], // post-explosive 1.5 -> unmodified
    ])(
      'respects the exact floor boundary at penalty %s -> baseDef %s',
      (explosivePenalties, expectedBase) => {
        const result = calculateDefensiveBV({
          totalArmorPoints: 0,
          totalStructurePoints: 33,
          tonnage: 20,
          runMP: 6,
          jumpMP: 0,
          explosivePenalties,
        });
        expect(result.totalDefensiveBV).toBeCloseTo(expectedBase * 1.2, 10);
      },
    );

    it('matches pinned MegaMek end-to-end for 20t 0-armor Mech with 5 unprotected ammo bins (BV 14)', () => {
      const direct = calculateMechBVDirect(
        {
          ...ammoBombMech,
          id: ammoBombMech.id!,
          chassis: 'Probe',
          model: 'AmmoBomb20',
          configuration: 'Biped',
          techBase: 'INNER_SPHERE',
          gyro: { type: 'STANDARD' },
          cockpit: 'STANDARD',
          structure: { type: 'STANDARD' },
          movement: { walk: 1, jump: 0 },
          equipment: [...ammoBombMech.equipment],
        },
        ammoBombMech.id!,
      );
      expect(direct.breakdown?.armorBV).toBe(0);
      expect(direct.breakdown?.structureBV).toBe(49.5);
      expect(direct.breakdown?.gyroBV).toBe(10);
      expect(direct.breakdown?.explosivePenalty).toBe(75);
      expect(direct.breakdown?.totalExplosivePenalty).toBe(75);
      expect(direct.breakdown?.defensiveFactor).toBe(1);
      expect(direct.breakdown?.defensiveBV).toBe(1);
      expect(direct.bv).toBe(14);
      expect(calculateUnitBV(ammoBombMech)).toBe(14);
    });

    it('flows floored defensive BV through calculateTotalBV and getBVBreakdown', () => {
      const cfg = {
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        heatSinkCapacity: 10,
        walkMP: 1,
        runMP: 2,
        jumpMP: 0,
        weapons: [],
        explosivePenalties: 75,
      };
      const breakdown = getBVBreakdown(cfg);
      expect(breakdown.defensiveBV).toBe(1);
      expect(calculateTotalBV(cfg)).toBe(breakdown.totalBV);
      expect(breakdown.totalBV).toBeGreaterThan(0);
    });

    it('no-penalty controls: preserves above-floor pools and floors positive sub-1 pools before TMM', () => {
      const normal = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 2,
        jumpMP: 0,
        explosivePenalties: 0,
      });
      expect(normal.totalDefensiveBV).toBe(59.5);

      // Synthetic valid-positive sub-1 pool with 0 penalty:
      // structureBV = 1 * 1.5 * 0.5 * 0.5 = 0.375, gyroBV = 0.2 * 0.5 = 0.1 => pool = 0.475 < 1
      const subOneNoPenalty = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 1,
        tonnage: 0.2,
        structureType: 'composite',
        engineMultiplier: 0.5,
        runMP: 6,
        jumpMP: 0,
        explosivePenalties: 0,
      });
      expect(subOneNoPenalty.structureBV).toBeCloseTo(0.375, 10);
      expect(subOneNoPenalty.gyroBV).toBeCloseTo(0.1, 10);
      expect(subOneNoPenalty.totalDefensiveBV).toBeCloseTo(1.2, 10);
    });

    it('does not silently legitimize corrupt empty, zero-structure, or non-finite Mech inputs', () => {
      const empty = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 0,
        tonnage: 0,
        runMP: 0,
        jumpMP: 0,
      });
      expect(empty.totalDefensiveBV).toBe(0);

      const zeroChassisWithEquipAndPenalty = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 0,
        tonnage: 0,
        runMP: 0,
        jumpMP: 0,
        defensiveEquipmentBV: 10,
        explosivePenalties: 15,
      });
      expect(zeroChassisWithEquipAndPenalty.totalDefensiveBV).toBe(-5);

      const nanArmor = calculateDefensiveBV({
        totalArmorPoints: Number.NaN,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 2,
        jumpMP: 0,
      });
      expect(Number.isNaN(nanArmor.totalDefensiveBV)).toBe(true);

      const infinitePenalty = calculateDefensiveBV({
        totalArmorPoints: 0,
        totalStructurePoints: 33,
        tonnage: 20,
        runMP: 2,
        jumpMP: 0,
        explosivePenalties: Number.POSITIVE_INFINITY,
      });
      expect(infinitePenalty.totalDefensiveBV).toBe(Number.NEGATIVE_INFINITY);
    });
  });

  describe('Non-large Aerospace (AeroBVCalculator.java:114 -> HeatTrackingBVCalculator.java:65-70)', () => {
    it.each([
      [
        'Aerospace Fighter',
        AerospaceSubType.AEROSPACE_FIGHTER,
        false,
        'standard',
        1.2,
      ],
      [
        'Conventional Fighter',
        AerospaceSubType.CONVENTIONAL_FIGHTER,
        false,
        'standard',
        1.1,
      ],
      [
        'Fixed-Wing Support',
        AerospaceSubType.CONVENTIONAL_FIGHTER,
        true,
        'standard',
        1.0,
      ],
      ['Small Craft', AerospaceSubType.SMALL_CRAFT, false, 'standard', 1.0],
      [
        'Stealth ASF',
        AerospaceSubType.AEROSPACE_FIGHTER,
        false,
        'stealth',
        1.5,
      ],
    ] as const)(
      '%s floors post-explosive defensive BV to 1 before typeModifier while keeping raw explosivePenalties = 15',
      (_label, subType, isSupportVehicle, armorType, expectedDefensive) => {
        const result = calculateAerospaceDefensiveBV({
          ...baseAero,
          subType,
          isSupportVehicle,
          armorType,
          structuralIntegrity: 1,
          totalArmorPoints: 0,
          equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
        });
        expect(result.siBV).toBe(2);
        expect(result.explosivePenalties).toBe(15);
        expect(result.defensive).toBeCloseTo(expectedDefensive, 10);
      },
    );

    it('floors explicit explosivePenalties before typeModifier even without techBase', () => {
      const result = calculateAerospaceDefensiveBV({
        ...baseAero,
        techBase: undefined,
        structuralIntegrity: 5,
        totalArmorPoints: 0,
        explosivePenalties: 50,
      });
      expect(result.siBV).toBe(10);
      expect(result.explosivePenalties).toBe(50);
      expect(result.defensive).toBeCloseTo(1.2, 10);
    });

    it('returns exact raw non-negative mounted penalty without mutating or coupling to defensivePool', () => {
      expect(
        calculateMountedAerospaceExplosivePenalty({
          techBase: 'INNER_SPHERE',
          equipment: [],
        }),
      ).toBe(0);
      expect(
        calculateMountedAerospaceExplosivePenalty({
          techBase: 'INNER_SPHERE',
          equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
        }),
      ).toBe(15);
      expect(
        calculateMountedAerospaceExplosivePenalty({
          techBase: 'CLAN',
          equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
        }),
      ).toBe(0);
    });

    it('no-penalty controls: preserves Clan/CASE SI>=1 pools and floors positive sub-1 pools with explosivePenalties = 0', () => {
      const clanProtected = calculateAerospaceDefensiveBV({
        ...baseAero,
        techBase: 'CLAN',
        structuralIntegrity: 1,
        totalArmorPoints: 0,
        equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
      });
      expect(clanProtected.explosivePenalties).toBe(0);
      expect(clanProtected.defensive).toBeCloseTo(2.4, 10);

      // Synthetic valid-positive sub-1 pool (SI = 0.25 => siBV = 0.5 < 1), no penalty
      for (const techBase of ['INNER_SPHERE', 'CLAN', undefined] as const) {
        const subOne = calculateAerospaceDefensiveBV({
          ...baseAero,
          techBase,
          structuralIntegrity: 0.25,
          totalArmorPoints: 0,
          equipment: [],
        });
        expect(subOne.siBV).toBe(0.5);
        expect(subOne.explosivePenalties).toBe(0);
        expect(subOne.defensive).toBeCloseTo(1.2, 10);
      }
    });

    it('does not silently legitimize corrupt SI = 0 or non-finite Aerospace inputs', () => {
      // Corrupt Life Boat (SI = 0, armor = 0, IS): must stay 0, never synthesize BV = 1
      const corruptLifeBoat = calculateAerospaceBV({
        ...baseAero,
        subType: AerospaceSubType.SMALL_CRAFT,
        techBase: 'INNER_SPHERE',
        tonnage: 5,
        structuralIntegrity: 0,
        totalArmorPoints: 0,
        equipment: [],
      });
      expect(corruptLifeBoat.explosivePenalties).toBe(0);
      expect(corruptLifeBoat.defensive).toBe(0);
      expect(corruptLifeBoat.final).toBe(0);

      // Same corrupt Life Boat through bvAdapter must throw regardless of techBase
      const corruptContractLifeBoat = {
        id: 'corrupt-life-boat',
        unitType: 'Small Craft',
        techBase: 'INNER_SPHERE',
        tonnage: 5,
        structuralIntegrity: 0,
        movement: { safeThrust: 0, maxThrust: 0 },
        armor: { type: 'AEROSPACE', byArc: { NOSE: 0 } },
        equipment: [],
      };
      expect(() => calculateUnitBV(corruptContractLifeBoat)).toThrow(
        /Invalid Small Craft BV/,
      );

      // Corrupt SI = 0 with ammo must keep exact penalty = 15 and negative defensive BV
      const corruptWithAmmo = calculateAerospaceDefensiveBV({
        ...baseAero,
        structuralIntegrity: 0,
        totalArmorPoints: 0,
        equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
      });
      expect(corruptWithAmmo.explosivePenalties).toBe(15);
      expect(corruptWithAmmo.defensive).toBeCloseTo(-18, 10);

      // Corrupt SI = 0 with small armor (armorBV = 10) + ammo (15) must not floor to 1
      const corruptSmallArmorAmmo = calculateAerospaceDefensiveBV({
        ...baseAero,
        structuralIntegrity: 0,
        totalArmorPoints: 4,
        equipment: [{ id: 'is-ammo-lrm-10', location: 'Fuselage' }],
      });
      expect(corruptSmallArmorAmmo.explosivePenalties).toBe(15);
      expect(corruptSmallArmorAmmo.defensive).toBeCloseTo(-6, 10);

      // Non-finite inputs must remain non-finite
      const infinitePenalty = calculateAerospaceDefensiveBV({
        ...baseAero,
        structuralIntegrity: 1,
        totalArmorPoints: 0,
        explosivePenalties: Number.POSITIVE_INFINITY,
      });
      expect(infinitePenalty.defensive).toBe(Number.NEGATIVE_INFINITY);
    });
  });

  describe('Large Aerospace exceptions (LargeAeroBVCalculator.java:145-146)', () => {
    it.each([
      [UnitType.DROPSHIP, 0.25, 0.5, 1.0],
      [UnitType.JUMPSHIP, 0.025, 0.5, 0.75],
      [UnitType.WARSHIP, 0.025, 0.5, 0.8],
      [UnitType.SPACE_STATION, 0.025, 0.5, 0.7],
    ] as const)(
      '%s has neither explosive penalty nor minimum-1 defensive floor',
      (subType, structuralIntegrity, expectedSiBV, typeModifier) => {
        const result = calculateAerospaceDefensiveBV({
          subType,
          techBase: 'INNER_SPHERE',
          structuralIntegrity,
          totalArmorPoints: 0,
          armorType: 'standard',
          equipment: [{ id: 'is-ammo-lrm-10', location: 'Nose' }],
          explosivePenalties: 99,
        });
        expect(result.siBV).toBeCloseTo(expectedSiBV, 10);
        expect(result.explosivePenalties).toBe(0);
        expect(result.defensive).toBeCloseTo(expectedSiBV * typeModifier, 10);
      },
    );
  });
});
