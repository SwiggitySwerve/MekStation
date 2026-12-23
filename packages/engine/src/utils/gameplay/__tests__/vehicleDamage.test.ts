/**
 * Vehicle damage pipeline tests.
 *
 * Covers:
 *  - Armor → structure → no-transfer chain (task 3.1–3.3)
 *  - Location destruction → vehicle destroyed on fatal loc (task 3.4)
 *  - Motive rolls follow the location roll
 *  - Turret destruction does NOT destroy vehicle
 *  - Rotor destruction → crash check + immobilized (task 7.2)
 *
 * @spec openspec/changes/add-vehicle-combat-behavior/specs/combat-resolution/spec.md
 */

import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { IVehicleHitLocationResult } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  createVehicleCombatState,
  vehicleResolveDamage,
} from '../vehicleDamage';
import { determineVehicleHitLocationFromRoll } from '../vehicleHitLocation';

function mkHit(
  location: IVehicleHitLocationResult['location'],
  direction: IVehicleHitLocationResult['direction'] = 'front',
  roll = 7,
  isTAC = false,
): IVehicleHitLocationResult {
  return {
    dice: [3, 4],
    roll,
    direction,
    location,
    isTAC,
  };
}

function mkState() {
  return createVehicleCombatState({
    unitId: 'tank-1',
    motionType: GroundMotionType.TRACKED,
    originalCruiseMP: 4,
    armor: {
      [VehicleLocation.FRONT]: 10,
      [VehicleLocation.LEFT]: 8,
      [VehicleLocation.RIGHT]: 8,
      [VehicleLocation.REAR]: 6,
      [VehicleLocation.TURRET]: 8,
      [VehicleLocation.BODY]: 0,
    } as Partial<Record<VehicleLocation | VTOLLocation, number>>,
    structure: {
      [VehicleLocation.FRONT]: 5,
      [VehicleLocation.LEFT]: 5,
      [VehicleLocation.RIGHT]: 5,
      [VehicleLocation.REAR]: 5,
      [VehicleLocation.TURRET]: 5,
      [VehicleLocation.BODY]: 5,
    } as Partial<Record<VehicleLocation | VTOLLocation, number>>,
  });
}

function fixedDiceRoller(values: readonly number[]) {
  let index = 0;
  return () => values[index++] ?? 1;
}

describe('vehicleDamage', () => {
  describe('armor → structure transfer (tasks 3.1, 3.2)', () => {
    it('small damage to armor only — no structure exposure, no motive roll', () => {
      const state = mkState();
      const result = vehicleResolveDamage(state, mkHit('front'), 3);

      const loc = result.locationDamages[0];
      expect(loc.armorDamage).toBe(3);
      expect(loc.structureDamage).toBe(0);
      expect(loc.armorRemaining).toBe(7);
      expect(loc.structureExposed).toBe(false);
      expect(result.motiveRoll).toBeUndefined();
    });

    it('damage > armor → structure exposed', () => {
      const state = mkState();
      const result = vehicleResolveDamage(state, mkHit('front'), 12);

      const loc = result.locationDamages[0];
      expect(loc.armorDamage).toBe(10);
      expect(loc.structureDamage).toBe(2);
      expect(loc.structureExposed).toBe(true);
      expect(result.motiveRoll).toBeUndefined();
    });
  });

  describe('no-adjacent-transfer (task 3.3)', () => {
    it('overflow damage past structure does NOT transfer to another location', () => {
      const state = mkState();
      const result = vehicleResolveDamage(state, mkHit('front'), 100);

      expect(result.locationDamages).toHaveLength(1);
      expect(result.locationDamages[0].location).toBe(VehicleLocation.FRONT);
      expect(result.locationDamages[0].destroyed).toBe(true);
      // Other locations untouched.
      expect(
        (result.state.armor as Record<string, number>)[VehicleLocation.LEFT],
      ).toBe(8);
    });
  });

  describe('destruction (task 3.4)', () => {
    it('fatal-location destruction destroys the vehicle', () => {
      const state = mkState();
      const result = vehicleResolveDamage(state, mkHit('front'), 100);
      expect(result.unitDestroyed).toBe(true);
      expect(result.destructionCause).toBe('damage');
    });

    it.each(['turret', 'left_side'] as const)(
      'losing the %s destroys the vehicle',
      (location) => {
        const result = vehicleResolveDamage(mkState(), mkHit(location), 100);
        expect(result.locationDamages[0].destroyed).toBe(true);
        expect(result.unitDestroyed).toBe(true);
      },
    );
  });

  describe('VTOL rotor', () => {
    const vtol = (cruise: number, penaltyMP = 0) => {
      const state = createVehicleCombatState({
        unitId: 'vtol-1',
        motionType: GroundMotionType.VTOL,
        originalCruiseMP: cruise,
        altitude: 3,
        armor: { [VTOLLocation.ROTOR]: 2 },
        structure: { [VTOLLocation.ROTOR]: 2 },
      });
      return { ...state, motive: { ...state.motive, penaltyMP } };
    };
    const rotorHit = determineVehicleHitLocationFromRoll('front', [5, 5], {
      isVTOL: true,
    });

    it.each([
      [1, 1],
      [10, 1],
      [11, 2],
      [20, 2],
    ])('takes a tenth of %i damage, rounded up', (damage, taken) => {
      const { locationDamages } = vehicleResolveDamage(
        vtol(8),
        rotorHit,
        damage,
      );
      expect(locationDamages[0].damage).toBe(taken);
    });

    it('takes a physical attack in full', () => {
      const { locationDamages } = vehicleResolveDamage(vtol(8), rotorHit, 3, {
        physical: true,
      });
      expect(locationDamages[0].damage).toBe(3);
    });

    it('loses 1 cruise MP for each hit and stops at none', () => {
      const first = vehicleResolveDamage(vtol(2), rotorHit, 5).state.motive;
      expect(first).toMatchObject({ penaltyMP: 1, immobilized: false });
      const last = vehicleResolveDamage(vtol(2, 1), rotorHit, 5).state.motive;
      expect(last.immobilized).toBe(true);
    });
  });

  describe('motive damage follows the location roll', () => {
    const hitFrom = (
      direction: 'front' | 'left' | 'rear',
      dice: [number, number],
    ) => determineVehicleHitLocationFromRoll(direction, dice);
    const roll = (
      motionType: GroundMotionType,
      hit: ReturnType<typeof hitFrom>,
      armoredMotiveSystem = false,
    ) =>
      vehicleResolveDamage({ ...mkState(), motionType }, hit, 1, {
        diceRoller: fixedDiceRoller([2, 2]),
        armoredMotiveSystem,
      }).motiveRoll?.roll;
    const { HOVER, TRACKED, WHEELED } = GroundMotionType;

    it('rolls on a 3, 4, 5 and 9 even when the armor holds', () => {
      const rolls: [number, number][] = [
        [1, 1],
        [1, 2],
        [2, 2],
        [2, 3],
        [3, 3],
        [3, 4],
        [4, 4],
        [4, 5],
        [5, 5],
      ];
      const rolling = rolls.filter(
        (dice) => roll(TRACKED, hitFrom('front', dice)) !== undefined,
      );
      expect(rolling.map(([a, b]) => a + b)).toEqual([3, 4, 5, 9]);
    });

    it('adds 2 from a side, 1 from the rear and the motion type', () => {
      expect(roll(TRACKED, hitFrom('front', [1, 2]))).toBe(4);
      expect(roll(TRACKED, hitFrom('left', [1, 2]))).toBe(6);
      expect(roll(TRACKED, hitFrom('rear', [1, 2]))).toBe(5);
      expect(roll(WHEELED, hitFrom('left', [1, 2]))).toBe(8);
      expect(roll(HOVER, hitFrom('front', [1, 2]))).toBe(7);
    });

    it('takes 2 off for an armored motive system', () => {
      expect(roll(HOVER, hitFrom('front', [1, 2]), true)).toBe(5);
    });
  });
});
