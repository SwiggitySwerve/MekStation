/**
 * Component-level rounding precision tests for vehicle turrets and power amplifiers.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `RoundWeight.java:56,58,62-68,119-121,164-166` (gram truncation before ceiling)
 * - `MiscType.java:563-607` (sponson/pintle `RoundWeight.STANDARD`)
 * - `Entity.java:16145-16182` (`getPowerAmplifierWeight` -> `RoundWeight.nextHalfTon`)
 * - `TestTank.java:178-227,739-765`; `Tank.java:3135-3169`
 */

import { EngineType } from '@/types/construction/EngineType';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import {
  computePowerAmplifierWeight,
  validatePowerAmplifiers,
} from '../powerAmplifier';
import {
  computeTurretWeight,
  computeVehiclePintleMechanismWeight,
  computeVehicleSponsonMechanismWeight,
  computeVehicleTurretMechanismWeight,
  validateTurretWeight,
} from '../turret';

function sumRepeated(value: number, count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += value;
  }
  return total;
}

describe('vehicle turret component rounding precision (RoundWeight.STANDARD)', () => {
  const sum25x02 = sumRepeated(0.2, 25); // 5.000000000000002
  const sum25x04 = sumRepeated(0.4, 25); // 10.000000000000004
  const sum50x03 = sumRepeated(0.3, 50); // 15.000000000000014

  it('reproduces IEEE-754 drift in raw sums and avoids phantom +0.5 t on combat turrets', () => {
    expect(sum25x02).toBeGreaterThan(5);
    expect(sum25x04).toBeGreaterThan(10);
    expect(sum50x03).toBeGreaterThan(15);

    for (const type of [TurretType.SINGLE, TurretType.DUAL, TurretType.CHIN]) {
      expect(computeTurretWeight(type, sum25x02)).toBe(0.5);
      expect(computeTurretWeight(type, sum25x04)).toBe(1);
      expect(computeTurretWeight(type, sum50x03)).toBe(1.5);
    }
  });

  it('avoids phantom +0.5 t on sponson sides and shared sponson mechanism', () => {
    expect(sum25x04).toBeGreaterThan(10);
    expect(computeTurretWeight(TurretType.SPONSON_LEFT, sum25x04)).toBe(0.5);
    expect(computeTurretWeight(TurretType.SPONSON_RIGHT, sum25x04)).toBe(0.5);
    expect(
      computeVehicleSponsonMechanismWeight({
        equipmentWeight: sum25x02,
        count: 2,
      }),
    ).toBe(0.25);
  });

  it('preserves genuine positive overshoots including sub-cent gram overshoots', () => {
    for (const type of [TurretType.SINGLE, TurretType.DUAL, TurretType.CHIN]) {
      expect(computeTurretWeight(type, 5.0001)).toBe(1);
      expect(computeTurretWeight(type, 5.00001)).toBe(1); // 0.500001 t (+1 g) -> 1.0 t
      expect(computeTurretWeight(type, 10.0001)).toBe(1.5);
    }
    expect(computeTurretWeight(TurretType.SPONSON_LEFT, 10.0002)).toBe(1);
    expect(computeTurretWeight(TurretType.SPONSON_RIGHT, 10.00002)).toBe(1);
  });

  it('handles kilogram rounding drift and genuine kg overshoots', () => {
    const sum10x003 = sumRepeated(0.03, 10); // 0.30000000000000004
    expect(sum10x003).toBeGreaterThan(0.3);
    expect(computeTurretWeight(TurretType.SINGLE, sum10x003, true)).toBe(0.03);
    expect(computeTurretWeight(TurretType.SINGLE, 0.3001, true)).toBe(0.031);
  });

  it('accepts binary64 sum drift in validateTurretWeight and rejects real overshoot', () => {
    expect(validateTurretWeight(TurretType.SINGLE, sum25x02, 0.5)).toEqual([]);
    expect(validateTurretWeight(TurretType.SINGLE, 5.0001, 0.5)).toEqual([
      expect.objectContaining({
        ruleId: 'VAL-VEHICLE-TURRET',
        message: 'Turret mechanism weight should be 1t — found 0.5t',
      }),
    ]);
  });

  it('truncates gram noise on Omni baseChassisWeight without hiding real overshoots', () => {
    const noisy = computeVehicleTurretMechanismWeight({
      type: TurretType.SINGLE,
      equipmentWeight: 5,
      isOmni: true,
      baseChassisWeight: 0.5 + 1e-16,
    });
    expect(noisy).toEqual({
      weight: 0.5,
      allowanceOverloaded: false,
      issues: [],
    });

    const over = computeVehicleTurretMechanismWeight({
      type: TurretType.SINGLE,
      equipmentWeight: 5,
      isOmni: true,
      baseChassisWeight: 0.5001,
    });
    expect(over).toEqual({
      weight: 1,
      allowanceOverloaded: false,
      issues: [],
    });

    const negZero = computeVehicleTurretMechanismWeight({
      type: TurretType.SINGLE,
      equipmentWeight: 0,
      isOmni: true,
      baseChassisWeight: -0,
    });
    expect(negZero.weight).toBe(0);
    expect(Object.is(negZero.weight, -0)).toBe(false);
    expect(negZero.allowanceOverloaded).toBe(false);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
    'rejects invalid numeric input %s in computeTurretWeight without forging zero',
    (invalid) => {
      expect(
        Number.isNaN(computeTurretWeight(TurretType.SINGLE, invalid)),
      ).toBe(true);
      expect(
        Number.isNaN(computeTurretWeight(TurretType.SPONSON_LEFT, invalid)),
      ).toBe(true);
      expect(
        Number.isNaN(computeTurretWeight(TurretType.SINGLE, invalid, true)),
      ).toBe(true);
    },
  );

  it('returns null on numeric overflow in sponson and pintle mechanism helpers', () => {
    expect(
      computeVehicleSponsonMechanismWeight({
        equipmentWeight: Number.MAX_VALUE,
        count: 1,
      }),
    ).toBeNull();
    expect(
      computeVehiclePintleMechanismWeight({
        weaponWeight: Number.MAX_VALUE,
        count: 1,
      }),
    ).toBeNull();
  });
});

describe('vehicle power amplifier component rounding precision (Entity.java:16181)', () => {
  const sum25x02 = sumRepeated(0.2, 25); // 5.000000000000002
  const sum25x04 = sumRepeated(0.4, 25); // 10.000000000000004
  const sum50x03 = sumRepeated(0.3, 50); // 15.000000000000014

  it('avoids phantom +0.5 t on binary64 energy-weapon sum drift', () => {
    expect(computePowerAmplifierWeight(sum25x02)).toBe(0.5);
    expect(computePowerAmplifierWeight(sum25x04)).toBe(1);
    expect(computePowerAmplifierWeight(sum50x03)).toBe(1.5);
    expect(validatePowerAmplifiers(EngineType.ICE, sum25x02, 0.5)).toEqual({
      isValid: true,
      required: true,
      computedWeight: 0.5,
      errors: [],
    });
  });

  it('preserves genuine positive overshoots including +1 g at amplifier step', () => {
    expect(computePowerAmplifierWeight(5.0001)).toBe(1);
    expect(computePowerAmplifierWeight(5.00001)).toBe(1); // 0.500001 t -> 1.0 t
    expect(computePowerAmplifierWeight(10.0001)).toBe(1.5);
    const rejected = validatePowerAmplifiers(EngineType.ICE, 5.0001, 0.5);
    expect(rejected.isValid).toBe(false);
    expect(rejected.computedWeight).toBe(1);
    expect(rejected.errors).toHaveLength(1);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
    'rejects invalid numeric input %s in computePowerAmplifierWeight and validatePowerAmplifiers',
    (invalid) => {
      expect(Number.isNaN(computePowerAmplifierWeight(invalid))).toBe(true);

      const badEnergy = validatePowerAmplifiers(EngineType.ICE, invalid, 0);
      expect(badEnergy.isValid).toBe(false);
      expect(Number.isNaN(badEnergy.computedWeight)).toBe(true);
      expect(badEnergy.errors).toHaveLength(1);
      expect(badEnergy.errors[0].message).not.toMatch(/NaN|Infinity/);

      const badDeclared = validatePowerAmplifiers(EngineType.ICE, 0, invalid);
      expect(badDeclared.isValid).toBe(false);
      expect(badDeclared.errors).toHaveLength(1);
      expect(badDeclared.errors[0].message).not.toMatch(/NaN|Infinity/);
    },
  );
});
