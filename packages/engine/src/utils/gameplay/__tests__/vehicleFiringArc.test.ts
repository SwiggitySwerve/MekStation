import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Facing, FiringArc } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import { calculateFiringArc } from '../firingArc';
import { createVehicleCombatState } from '../vehicleDamage';
import {
  getTurretArcs,
  getVehicleWeaponArcs,
  isPrimaryTurretLocked,
  isSecondaryTurretLocked,
} from '../vehicleFiringArc';

describe('vehicleFiringArc', () => {
  describe('getTurretArcs', () => {
    it.each([
      [TurretType.SINGLE, [FiringArc.Front]],
      [TurretType.DUAL, [FiringArc.Front]],
      [TurretType.CHIN, [FiringArc.Front]],
      [TurretType.SPONSON_LEFT, [FiringArc.Front, FiringArc.Left]],
      [TurretType.SPONSON_RIGHT, [FiringArc.Front, FiringArc.Right]],
      [TurretType.NONE, []],
      [undefined, []],
    ])('%s turret covers %j', (turretType, expected) => {
      expect(getTurretArcs(turretType, false)).toEqual(expected);
    });
  });

  describe('getVehicleWeaponArcs — chassis-mounted', () => {
    const base = {
      isTurretMounted: false,
      isSponsonMounted: false,
      turretLocked: false,
    };

    it.each([
      [VehicleLocation.FRONT, [FiringArc.Front]],
      [VehicleLocation.LEFT, [FiringArc.Left]],
      [VehicleLocation.REAR, [FiringArc.Rear]],
      [VehicleLocation.BODY, [FiringArc.Front]],
      // TURRET location without isTurretMounted.
      [VehicleLocation.TURRET, []],
    ])('%s mount covers %j', (mountLocation, expected) => {
      const r = getVehicleWeaponArcs({ ...base, mountLocation });
      expect(r).toEqual(expected);
    });
  });

  describe('getVehicleWeaponArcs — turret-mounted', () => {
    it.each([
      ['unlocked', false],
      ['locked', true],
    ])('primary SINGLE turret %s → Front only', (_state, turretLocked) => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: TurretType.SINGLE,
        turretLocked,
      });
      expect(r).toEqual([FiringArc.Front]);
    });

    it('secondary turret uses secondaryTurretType and secondaryTurretLocked', () => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: TurretType.SINGLE,
        turretLocked: false,
        isSecondary: true,
        secondaryTurretType: TurretType.SINGLE,
        secondaryTurretLocked: true,
      });
      expect(r).toEqual([FiringArc.Front]);
    });
  });

  describe('getVehicleWeaponArcs — sponson-mounted', () => {
    it.each([
      [VehicleLocation.LEFT, [FiringArc.Front, FiringArc.Left]],
      [VehicleLocation.RIGHT, [FiringArc.Front, FiringArc.Right]],
    ])('sponson on %s side covers %j', (mountLocation, expected) => {
      const r = getVehicleWeaponArcs({
        mountLocation,
        isTurretMounted: false,
        isSponsonMounted: true,
        turretLocked: false,
      });
      expect(r).toEqual(expected);
    });
  });

  describe('vehicle chassis mounts - MegaMek arc boundaries', () => {
    // Whether the arc the attacker stands in is one the body mount covers,
    // for a north-facing vehicle at the origin.
    const reaches = (
      attackerPos: { q: number; r: number },
      mountLocation: VehicleLocation,
    ) =>
      getVehicleWeaponArcs({
        mountLocation,
        isTurretMounted: false,
        isSponsonMounted: false,
        turretLocked: false,
      }).includes(
        calculateFiringArc(attackerPos, { q: 0, r: 0 }, Facing.North),
      );

    it('front-mounted weapons own the front/side boundary hexes', () => {
      expect(reaches({ q: 1, r: -1 }, VehicleLocation.FRONT)).toBe(true);
      expect(reaches({ q: -1, r: 0 }, VehicleLocation.FRONT)).toBe(true);
    });

    it('side-mounted weapons own the rear/side boundary hexes', () => {
      expect(reaches({ q: 1, r: 0 }, VehicleLocation.RIGHT)).toBe(true);
      expect(reaches({ q: -1, r: 1 }, VehicleLocation.LEFT)).toBe(true);
      expect(reaches({ q: 1, r: 0 }, VehicleLocation.REAR)).toBe(false);
    });
  });

  describe('lock helpers', () => {
    it('reports primary / secondary lock state from IVehicleCombatState', () => {
      const base = createVehicleCombatState({
        unitId: 'tank',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: {},
        structure: {},
      });
      expect(isPrimaryTurretLocked(base)).toBe(false);
      expect(isSecondaryTurretLocked(base)).toBe(false);

      const locked = {
        ...base,
        turretLock: { primaryLocked: true, secondaryLocked: false },
      };
      expect(isPrimaryTurretLocked(locked)).toBe(true);
      expect(isSecondaryTurretLocked(locked)).toBe(false);
    });
  });
});
