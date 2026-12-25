import {
  INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
  groundToAirIndirectWeaponBlockedReason,
} from '../groundToAir';
import { createAerospaceCombatState } from '../state';

function groundUnit() {
  return { combatState: undefined };
}

function aeroUnit(altitude: number) {
  return {
    combatState: {
      kind: 'aero' as const,
      state: createAerospaceCombatState({
        maxSI: 10,
        armorByArc: { nose: 10, leftWing: 8, rightWing: 8, aft: 6 },
        heatSinks: 10,
        fuelPoints: 20,
        safeThrust: 6,
        maxThrust: 9,
        altitude,
      }),
    },
  };
}

describe('ground-to-air indirect fire restriction', () => {
  it('blocks indirect-fire-capable weapons in indirect mode against airborne aerospace targets', () => {
    expect(
      groundToAirIndirectWeaponBlockedReason(groundUnit(), aeroUnit(3), {
        id: 'minimum-lrm',
        mode: 'Indirect',
      }),
    ).toBe(INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION);
  });

  it('does not block direct shots, airborne attackers, or grounded targets', () => {
    expect(
      groundToAirIndirectWeaponBlockedReason(groundUnit(), aeroUnit(3), {
        id: 'minimum-lrm',
        mode: 'Direct',
      }),
    ).toBeUndefined();
    expect(
      groundToAirIndirectWeaponBlockedReason(aeroUnit(4), aeroUnit(3), {
        id: 'minimum-lrm',
        mode: 'Indirect',
      }),
    ).toBeUndefined();
    expect(
      groundToAirIndirectWeaponBlockedReason(groundUnit(), aeroUnit(0), {
        id: 'minimum-lrm',
        mode: 'Indirect',
      }),
    ).toBeUndefined();
  });
});
