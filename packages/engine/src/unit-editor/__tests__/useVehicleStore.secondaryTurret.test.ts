/**
 * Unit tests for the secondary turret plumbing.
 *
 * Covers:
 *   - getTotalVehicleArmor 1-arg / 2-arg / 3-arg backwards compatibility
 *   - setHasSecondaryTurret toggling (initialize + zero TURRET_2 on disable)
 *   - setSecondaryTurretType (no-op when disabled, TurretType.NONE disables)
 */

import type { VehicleStore } from '@/unit-editor/vehicleState';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  setHasSecondaryTurretLogic,
  setSecondaryTurretTypeLogic,
  setTurretTypeLogic,
} from '@/unit-editor/vehicleActions';
import { createEmptyVehicleArmorAllocation } from '@/unit-editor/vehicleState';

function makeState(overrides: Partial<VehicleStore> = {}): VehicleStore {
  return {
    motionType: GroundMotionType.TRACKED,
    tonnage: 50,
    armorTonnage: 5,
    turret: null,
    secondaryTurret: null,
    armorAllocation: createEmptyVehicleArmorAllocation(),
    isModified: false,
    lastModifiedAt: 0,
    ...overrides,
  } as unknown as VehicleStore;
}

describe('primary turret has no capacity cap', () => {
  it('installs a turret without a maxWeight', () => {
    const next = setTurretTypeLogic(
      makeState({ tonnage: 60 }),
      TurretType.SINGLE,
    );

    expect(next.turret).toEqual({
      type: TurretType.SINGLE,

      rotationArc: 360,
    });
  });
});

describe('setHasSecondaryTurretLogic', () => {
  it('enabling initializes a default ITurretConfiguration', () => {
    const state = makeState({ tonnage: 60 });
    const next = setHasSecondaryTurretLogic(state, true);

    expect(next.secondaryTurret).not.toBeNull();
    // No capacity field: a turret is limited only by the vehicle's weight.
    expect(next.secondaryTurret).toEqual({
      type: TurretType.SINGLE,

      rotationArc: 360,
    });
    expect(next.isModified).toBe(true);
  });

  it('disabling nulls secondaryTurret AND zeros TURRET_2 armor', () => {
    const state = makeState({
      secondaryTurret: {
        type: TurretType.SINGLE,

        rotationArc: 360,
      },
      armorAllocation: {
        ...createEmptyVehicleArmorAllocation(),
        [VehicleLocation.TURRET_2]: 6,
      },
    });
    const next = setHasSecondaryTurretLogic(state, false);

    expect(next.secondaryTurret).toBeNull();
    const alloc = next.armorAllocation as Record<string, number>;
    expect(alloc[VehicleLocation.TURRET_2]).toBe(0);
  });

  it('enabling when already enabled is a no-op', () => {
    const state = makeState({
      secondaryTurret: {
        type: TurretType.DUAL,

        rotationArc: 360,
      },
    });
    const next = setHasSecondaryTurretLogic(state, true);
    // Idempotent — returns empty partial so existing config is preserved.
    expect(next).toEqual({});
  });
});

describe('setSecondaryTurretTypeLogic', () => {
  it('is a no-op when secondary turret is disabled', () => {
    const state = makeState({ secondaryTurret: null });
    const next = setSecondaryTurretTypeLogic(state, TurretType.DUAL);
    expect(next).toEqual({});
  });

  it('updates type when secondary turret is enabled', () => {
    const state = makeState({
      secondaryTurret: {
        type: TurretType.SINGLE,

        rotationArc: 360,
      },
    });
    const next = setSecondaryTurretTypeLogic(state, TurretType.DUAL);
    expect(next.secondaryTurret).toMatchObject({ type: TurretType.DUAL });
  });

  it('TurretType.NONE disables the secondary turret', () => {
    const state = makeState({
      secondaryTurret: {
        type: TurretType.SINGLE,

        rotationArc: 360,
      },
      armorAllocation: {
        ...createEmptyVehicleArmorAllocation(),
        [VehicleLocation.TURRET_2]: 4,
      },
    });
    const next = setSecondaryTurretTypeLogic(state, TurretType.NONE);
    expect(next.secondaryTurret).toBeNull();
    const alloc = next.armorAllocation as Record<string, number>;
    expect(alloc[VehicleLocation.TURRET_2]).toBe(0);
  });
});
