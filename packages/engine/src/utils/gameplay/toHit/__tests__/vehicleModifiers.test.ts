/**
 * Tests for vehicle-specific to-hit modifiers.
 *
 * A pivoted chin turret adds +1, as in MegaMek `Tank.java`.
 */

import { describe, expect, it } from '@jest/globals';

import { TurretType } from '@/types/unit/VehicleInterfaces';

import { calculateChinTurretPivotModifier } from '../vehicleModifiers';

describe('calculateChinTurretPivotModifier', () => {
  describe('positive cases (penalty applies)', () => {
    it('returns +1 modifier when chin turret pivoted and weapon is turret-mounted', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.CHIN,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: true,
      });

      expect(result).not.toBeNull();
      expect(result?.value).toBe(1);
      expect(result?.name).toBe('Chin Turret Pivot');
      expect(result?.source).toBe('other');
      expect(result?.description).toContain('Chin turret pivoted');
    });
  });

  describe('negative cases (penalty does NOT apply)', () => {
    it('returns null when chin turret did NOT pivot this turn', () => {
      // Same chin-turret weapon, but no pivot occurred -> no penalty.
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.CHIN,
        turretPivotedThisTurn: false,
        weaponIsTurretMounted: true,
      });

      expect(result).toBeNull();
    });

    it('returns null for body-mounted weapon even when chin turret pivoted', () => {
      // Body weapons don't move with the chin turret -> no penalty.
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.CHIN,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: false,
      });

      expect(result).toBeNull();
    });

    it('returns null for sponson-mounted weapon (sponsons are independent of chin turret)', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.CHIN,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: false, // sponson, not main turret
      });

      expect(result).toBeNull();
    });

    it('returns null when turret type is SINGLE (only CHIN qualifies)', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.SINGLE,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: true,
      });

      expect(result).toBeNull();
    });

    it('returns null when turret type is DUAL (only CHIN qualifies)', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.DUAL,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: true,
      });

      expect(result).toBeNull();
    });

    it('returns null when no turret type is supplied', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: undefined,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: true,
      });

      expect(result).toBeNull();
    });

    it('returns null when turret type is NONE', () => {
      const result = calculateChinTurretPivotModifier({
        turretType: TurretType.NONE,
        turretPivotedThisTurn: true,
        weaponIsTurretMounted: true,
      });

      expect(result).toBeNull();
    });
  });
});
