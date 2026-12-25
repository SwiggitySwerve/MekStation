import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import {
  ELITE_SHIELDED_AERO_SRCS_ID,
  IMPROVED_SHIELDED_AERO_SRCS_ID,
  IMPROVED_SRCS_ID,
  SHIELDED_AERO_SRCS_ID,
  STANDARD_SRCS_ID,
  isRoboticControlId,
  resolveRoboticControlWeight,
  standardRoboticControlWeight,
} from '../roboticControl';
import { sizeByUnitTonnage } from '../unitTonnageMount';

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:745-768.
 * Verifies every F_SRCS / F_SASRCS variant across fighter, DropShip,
 * SpaceStation and JumpShip/WarShip hierarchies.
 */
describe('roboticControl (MegaMek MiscType.java:745-768)', () => {
  it('preserves standard SRCS behavior for <10 t and >=10 t units', () => {
    expect(standardRoboticControlWeight(9)).toBe(0);
    expect(standardRoboticControlWeight(10)).toBe(0.5);
    expect(standardRoboticControlWeight(50)).toBe(2.5);
    expect(standardRoboticControlWeight(55)).toBe(3);

    const mount: IMountedEquipmentInstance = {
      instanceId: 'm1',
      equipmentId: STANDARD_SRCS_ID,
      name: 'SRCS',
      category: EquipmentCategory.MISC_EQUIPMENT,
      weight: 0,
      criticalSlots: 1,
      heat: 0,
      techBase: TechBase.INNER_SPHERE,
      isRearMounted: false,
      isRemovable: true,
      isOmniPodMounted: false,
    };
    expect(sizeByUnitTonnage(mount, 50).weight).toBe(2.5);
    expect(sizeByUnitTonnage(mount, undefined).weight).toBe(0);
  });

  // MiscType.java:724-730 at the same pin.
  it.each([
    ['droneoperatingsystem', 50, 5.5],
    ['droneoperatingsystem', 75, 8],
    ['boobytrap', 50, 5],
    ['boobytrap', 75, 7.5],
  ])('weighs %s on a %d-ton unit', (equipmentId, tonnage, weight) => {
    const mount = { equipmentId, weight: 0 } as IMountedEquipmentInstance;
    expect(sizeByUnitTonnage(mount, tonnage).weight).toBe(weight);
  });

  it('recognizes all five SRCS / SASRCS catalog identifiers', () => {
    expect(isRoboticControlId(STANDARD_SRCS_ID)).toBe(true);
    expect(isRoboticControlId(IMPROVED_SRCS_ID)).toBe(true);
    expect(isRoboticControlId(SHIELDED_AERO_SRCS_ID)).toBe(true);
    expect(isRoboticControlId(IMPROVED_SHIELDED_AERO_SRCS_ID)).toBe(true);
    expect(isRoboticControlId(ELITE_SHIELDED_AERO_SRCS_ID)).toBe(true);
    expect(isRoboticControlId('caspardronecontrolsystem')).toBe(false);
  });

  it('distinguishes F_SRCS (+0.02) vs F_SASRCS (+0.01) improved and elite (+0.03) bands', () => {
    // 50 t aerospace fighter:
    // - Improved SRCS: 0.05 + 0.02 = 0.07 -> 3.5 t
    // - Improved Shielded Aero SRCS: 0.05 + 0.01 = 0.06 -> 3.0 t
    // - Elite Shielded Aero SRCS: 0.05 + 0.03 = 0.08 -> 4.0 t
    expect(resolveRoboticControlWeight(IMPROVED_SRCS_ID, { tonnage: 50 })).toBe(
      3.5,
    );
    expect(
      resolveRoboticControlWeight(IMPROVED_SHIELDED_AERO_SRCS_ID, {
        tonnage: 50,
      }),
    ).toBe(3);
    expect(
      resolveRoboticControlWeight(ELITE_SHIELDED_AERO_SRCS_ID, { tonnage: 50 }),
    ).toBe(4);
    expect(
      resolveRoboticControlWeight(SHIELDED_AERO_SRCS_ID, { tonnage: 45 }),
    ).toBe(2.5);
  });

  it('charges 1 t for improved variants below 10 t and 0 t for standard/elite', () => {
    expect(resolveRoboticControlWeight(IMPROVED_SRCS_ID, { tonnage: 5 })).toBe(
      1,
    );
    expect(
      resolveRoboticControlWeight(IMPROVED_SHIELDED_AERO_SRCS_ID, {
        tonnage: 5,
      }),
    ).toBe(1);
    expect(
      resolveRoboticControlWeight(SHIELDED_AERO_SRCS_ID, { tonnage: 5 }),
    ).toBe(0);
    expect(
      resolveRoboticControlWeight(ELITE_SHIELDED_AERO_SRCS_ID, { tonnage: 5 }),
    ).toBe(0);
  });

  it('applies DropShip, SpaceStation and JumpShip/WarShip non-drive percentages and rounding', () => {
    // DropShip (ETYPE_DROPSHIP): base 0.07, NEXT_HALF_TON
    expect(
      resolveRoboticControlWeight(STANDARD_SRCS_ID, {
        tonnage: 1000,
        entityKind: 'dropShip',
      }),
    ).toBe(70);
    expect(
      resolveRoboticControlWeight(IMPROVED_SRCS_ID, {
        tonnage: 1000,
        entityKind: 'dropShip',
      }),
    ).toBe(90);

    // JumpShip / WarShip (ETYPE_JUMPSHIP): base 0.10 of (tonnage - jumpDriveWeight), NEXT_TON
    expect(
      resolveRoboticControlWeight(STANDARD_SRCS_ID, {
        tonnage: 100_000,
        entityKind: 'jumpShip',
        jumpDriveWeight: 45_250,
      }),
    ).toBe(5475);

    // SpaceStation (ETYPE_SPACE_STATION + ETYPE_JUMPSHIP): base 0.07 of (tonnage - jumpDriveWeight), NEXT_TON
    expect(
      resolveRoboticControlWeight(STANDARD_SRCS_ID, {
        tonnage: 50_000,
        entityKind: 'spaceStation',
        jumpDriveWeight: 0,
      }),
    ).toBe(3500);
    expect(
      resolveRoboticControlWeight(IMPROVED_SHIELDED_AERO_SRCS_ID, {
        tonnage: 50_001,
        entityKind: 'spaceStation',
        jumpDriveWeight: 0,
      }),
    ).toBe(4001);

    // JumpShip hierarchy without jumpDriveWeight is unavailable (undefined)
    expect(
      resolveRoboticControlWeight(STANDARD_SRCS_ID, {
        tonnage: 100_000,
        entityKind: 'jumpShip',
      }),
    ).toBeUndefined();
  });
});
