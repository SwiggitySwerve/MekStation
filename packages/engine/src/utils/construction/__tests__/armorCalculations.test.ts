/**
 * Armor calculation invariants.
 *
 * Standard armor: 16 points/ton, no slots, ×1 cost.
 * Ferro-Fibrous: IS 17.92 pts/t (14 slots), Clan 19.2 pts/t (7 slots).
 * Hardened: 16 pts/t but ×2 cost multiplier.
 * Maximum head armor is 9 points; per-location max = 2× internal structure.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getExpectedArmorCapacity } from '@/utils/armor/armorRatios';

import {
  calculateArmorPoints,
  calculateArmorWeight,
  calculateOptimalArmorAllocation,
  getArmorCriticalSlots,
  getMaxArmorForLocation,
  getMaxTotalArmor,
  MAX_HEAD_ARMOR,
} from '../armorCalculations';

describe('calculateArmorPoints / calculateArmorWeight', () => {
  it('Standard armor: 16 pts per ton', () => {
    expect(calculateArmorPoints(10, ArmorTypeEnum.STANDARD)).toBe(160);
    expect(calculateArmorWeight(160, ArmorTypeEnum.STANDARD)).toBe(10);
    expect(calculateArmorWeight(8, ArmorTypeEnum.STANDARD)).toBe(0.5);
  });

  it('Ferro-Fibrous IS: 17.92 pts/t (math truncates point count)', () => {
    // 10 t × 17.92 = 179.2 → floor → 179
    expect(calculateArmorPoints(10, ArmorTypeEnum.FERRO_FIBROUS_IS)).toBe(179);
  });

  it('Ferro-Fibrous Clan: 19.2 pts/t', () => {
    // 5 t × 19.2 = 96 → floor → 96
    expect(calculateArmorPoints(5, ArmorTypeEnum.FERRO_FIBROUS_CLAN)).toBe(96);
  });

  it('weight rounds UP to nearest 0.5 ton', () => {
    // 161 / 16 = 10.0625 → ceil 0.5 → 10.5
    expect(calculateArmorWeight(161, ArmorTypeEnum.STANDARD)).toBe(10.5);
  });

  it('treats an unknown armor type as standard', () => {
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- Testing invalid input handling
    expect(calculateArmorWeight(16, 'INVALID' as any)).toBe(1);
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- Testing invalid input handling
    expect(calculateArmorPoints(1, 'INVALID' as any)).toBe(16);
  });
});

describe('getArmorCriticalSlots', () => {
  it('Standard armor consumes no critical slots', () => {
    expect(getArmorCriticalSlots(ArmorTypeEnum.STANDARD)).toBe(0);
  });

  it('Ferro-Fibrous IS uses 14 critical slots', () => {
    expect(getArmorCriticalSlots(ArmorTypeEnum.FERRO_FIBROUS_IS)).toBe(14);
  });

  it('Ferro-Fibrous Clan uses 7 critical slots', () => {
    expect(getArmorCriticalSlots(ArmorTypeEnum.FERRO_FIBROUS_CLAN)).toBe(7);
  });
});

describe('getMaxArmorForLocation', () => {
  it('Head is always 9 regardless of tonnage', () => {
    expect(getMaxArmorForLocation(20, 'head')).toBe(9);
    expect(getMaxArmorForLocation(100, 'Head')).toBe(9);
  });

  it('Other locations cap at 2× internal structure', () => {
    // 50t CT internal = 16 → max armor 32
    expect(getMaxArmorForLocation(50, 'centerTorso')).toBe(32);
    // 50t arm internal = 8 → max 16
    expect(getMaxArmorForLocation(50, 'leftArm')).toBe(16);
  });

  it('scales with tonnage', () => {
    expect(getMaxArmorForLocation(75, 'centerTorso')).toBeGreaterThan(
      getMaxArmorForLocation(20, 'centerTorso'),
    );
  });
});

describe('getMaxTotalArmor', () => {
  it('returns the sum across all biped locations', () => {
    // 50 t biped: head 9, CT 32, LT 24, RT 24, LA 16, RA 16, LL 24, RL 24
    // sum = 169
    const total = getMaxTotalArmor(50, MechConfiguration.BIPED);
    expect(total).toBe(169);
  });

  it('gives a quad more armor than a biped', () => {
    expect(getMaxTotalArmor(50, MechConfiguration.QUAD)).toBeGreaterThan(
      getMaxTotalArmor(50, MechConfiguration.BIPED),
    );
  });

  it('default configuration is biped', () => {
    expect(getMaxTotalArmor(50)).toBe(
      getMaxTotalArmor(50, MechConfiguration.BIPED),
    );
  });
});

describe('getExpectedArmorCapacity', () => {
  it('splits 75/25 front and rear', () => {
    expect(getExpectedArmorCapacity(100)).toEqual({ front: 75, rear: 25 });
  });
});

describe('calculateOptimalArmorAllocation (biped)', () => {
  it('allocates to head and center torso within the available points', () => {
    const r = calculateOptimalArmorAllocation(100, 50, MechConfiguration.BIPED);
    expect(r.totalAllocated).toBeLessThanOrEqual(100);
    expect(r.head).toBeGreaterThan(0);
    expect(r.centerTorsoFront).toBeGreaterThan(0);
  });

  it('respects head cap of 9', () => {
    const r = calculateOptimalArmorAllocation(200, 50);
    expect(r.head).toBeLessThanOrEqual(MAX_HEAD_ARMOR);
  });

  it('CT rear is 25% of CT total (rounded)', () => {
    const r = calculateOptimalArmorAllocation(150, 50);
    // ctRear = round(ct × 0.25); ctFront = ct - ctRear
    expect(r.centerTorsoRear).toBe(
      Math.round((r.centerTorsoFront + r.centerTorsoRear) * 0.25),
    );
  });

  it('allocates exactly the chassis maximum when offered more', () => {
    const r = calculateOptimalArmorAllocation(1000, 50);
    expect(r.totalAllocated).toBe(getMaxTotalArmor(50));
  });

  it('side torsos are symmetric (LT == RT, LA == RA, LL == RL)', () => {
    const r = calculateOptimalArmorAllocation(120, 50);
    expect(r.leftTorsoFront).toBe(r.rightTorsoFront);
    expect(r.leftTorsoRear).toBe(r.rightTorsoRear);
    expect(r.leftArm).toBe(r.rightArm);
    expect(r.leftLeg).toBe(r.rightLeg);
  });
});

describe('calculateOptimalArmorAllocation (quad)', () => {
  it('uses front/rear leg locations for quads', () => {
    const r = calculateOptimalArmorAllocation(100, 50, MechConfiguration.QUAD);
    expect(r.totalAllocated).toBeLessThanOrEqual(100);
    expect(r.frontLeftLeg).toBeGreaterThan(0);
    expect(r.rearLeftLeg).toBeGreaterThan(0);
    expect(r.frontLeftLeg).toBe(r.frontRightLeg);
    expect(r.rearLeftLeg).toBe(r.rearRightLeg);
  });
});

describe('calculateOptimalArmorAllocation (tripod)', () => {
  it('allocates to the center leg within the available points', () => {
    const r = calculateOptimalArmorAllocation(
      100,
      50,
      MechConfiguration.TRIPOD,
    );
    expect(r.totalAllocated).toBeLessThanOrEqual(100);
    expect(r.centerLeg).toBeGreaterThan(0);
  });
});
