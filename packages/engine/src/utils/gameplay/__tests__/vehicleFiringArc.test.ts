/**
 * Vehicle firing arc tests.
 */

import {
  VehicleLocation,
  type VTOLLocation,
} from '@/types/construction/UnitLocation';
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
    it('SINGLE turret → the forward arc of its facing', () => {
      const arcs = getTurretArcs(TurretType.SINGLE, false);
      expect(arcs).toEqual([FiringArc.Front]);
    });

    it('DUAL / CHIN same as SINGLE', () => {
      expect(getTurretArcs(TurretType.DUAL, false)).toEqual([FiringArc.Front]);
      expect(getTurretArcs(TurretType.CHIN, false)).toEqual([FiringArc.Front]);
    });

    it('locked turret → Front only', () => {
      expect(getTurretArcs(TurretType.SINGLE, true)).toEqual([FiringArc.Front]);
    });

    it('SPONSON_LEFT → [Front, Left]', () => {
      expect(getTurretArcs(TurretType.SPONSON_LEFT, false)).toEqual([
        FiringArc.Front,
        FiringArc.Left,
      ]);
    });

    it('SPONSON_RIGHT → [Front, Right]', () => {
      expect(getTurretArcs(TurretType.SPONSON_RIGHT, false)).toEqual([
        FiringArc.Front,
        FiringArc.Right,
      ]);
    });

    it('NONE or undefined → []', () => {
      expect(getTurretArcs(TurretType.NONE, false)).toEqual([]);
      expect(getTurretArcs(undefined, false)).toEqual([]);
    });
  });

  describe('getVehicleWeaponArcs — chassis-mounted', () => {
    const base = {
      isTurretMounted: false,
      isSponsonMounted: false,
      turretLocked: false,
    };

    it('FRONT mount → [Front]', () => {
      const r = getVehicleWeaponArcs({
        ...base,
        mountLocation: VehicleLocation.FRONT,
      });
      expect(r).toEqual([FiringArc.Front]);
    });

    it('LEFT mount → [Left]', () => {
      const r = getVehicleWeaponArcs({
        ...base,
        mountLocation: VehicleLocation.LEFT,
      });
      expect(r).toEqual([FiringArc.Left]);
    });

    it('REAR mount → [Rear]', () => {
      const r = getVehicleWeaponArcs({
        ...base,
        mountLocation: VehicleLocation.REAR,
      });
      expect(r).toEqual([FiringArc.Rear]);
    });

    it('BODY mount -> [Front]', () => {
      const r = getVehicleWeaponArcs({
        ...base,
        mountLocation: VehicleLocation.BODY,
      });
      expect(r).toEqual([FiringArc.Front]);
    });

    it('TURRET location without isTurretMounted → empty', () => {
      const r = getVehicleWeaponArcs({
        ...base,
        mountLocation: VehicleLocation.TURRET,
      });
      expect(r).toEqual([]);
    });
  });

  describe('getVehicleWeaponArcs — turret-mounted', () => {
    it('primary SINGLE turret unlocked → forward of the turret', () => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: TurretType.SINGLE,
        turretLocked: false,
      });
      expect(r).toEqual([FiringArc.Front]);
    });

    it('primary SINGLE turret locked → Front only', () => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: TurretType.SINGLE,
        turretLocked: true,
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
    it('sponson on LEFT side → [Front, Left]', () => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.LEFT,
        isTurretMounted: false,
        isSponsonMounted: true,
        turretLocked: false,
      });
      expect(r).toEqual([FiringArc.Front, FiringArc.Left]);
    });

    it('sponson on RIGHT side → [Front, Right]', () => {
      const r = getVehicleWeaponArcs({
        mountLocation: VehicleLocation.RIGHT,
        isTurretMounted: false,
        isSponsonMounted: true,
        turretLocked: false,
      });
      expect(r).toEqual([FiringArc.Front, FiringArc.Right]);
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
        armor: {} as Partial<Record<VehicleLocation | VTOLLocation, number>>,
        structure: {} as Partial<
          Record<VehicleLocation | VTOLLocation, number>
        >,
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
