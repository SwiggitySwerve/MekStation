/**
 * Extra crew seats of combat vehicles (BLK `extra_seats`), MegaMek 48fcb2f64:
 * 0.5 t each (TestTank.java:296-298), one crew member each (Compute.java:7664-7666),
 * one item slot each (Tank.java:2676), 100 C-bills each
 * (CombatVehicleCostCalculator.java:189).
 */
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { EngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { computeVehicleCrewFigures, maxExtraCrewSeats } from '../crew';
import { combatVehicleSlotErrors } from '../itemSlots';
import { VehicleStructureType } from '../structure';
import { computeVehicleWeightBreakdown } from '../weightComposition';

const base = {
  unitType: UnitType.VEHICLE,
  tonnage: 20,
  motionType: GroundMotionType.TRACKED,
  engineType: EngineType.STANDARD,
  engineRating: 100,
  cruiseMP: 5,
  equipment: [],
  turret: null,
  secondaryTurret: null,
  isOmni: false,
  structureType: VehicleStructureType.STANDARD,
  armorTonnage: 2,
  powerAmpWeight: 0,
} as const;

const noEquipment = () => undefined;

describe('extra crew seats', () => {
  it('weigh half a ton each as carrying space', () => {
    const without = computeVehicleWeightBreakdown(base, noEquipment);
    const withSeats = computeVehicleWeightBreakdown(
      { ...base, extraCrewSeats: 3 },
      noEquipment,
    );
    expect(withSeats.carryingSpace).toBe(1.5);
    expect(withSeats.exact).toBe(without.exact! + 1.5);
    expect(withSeats.remaining).toBe(without.remaining! - 1.5);
    expect(without.carryingSpace).toBeUndefined();
  });

  it('add to the bays of the vehicle', () => {
    const weights = computeVehicleWeightBreakdown(
      { ...base, transporters: ['troopspace:2'], extraCrewSeats: 1 },
      noEquipment,
    );
    expect(weights.carryingSpace).toBe(2.5);
  });

  it('are one crew member each, also on an unarmed trailer', () => {
    const crew = (extraCrewSeats: number, isTrailer = false) =>
      computeVehicleCrewFigures(
        {
          ...base,
          ...(isTrailer ? { isTrailer, engineType: EngineType.ICE } : {}),
          extraCrewSeats,
        },
        noEquipment,
      ).requiredCrew;
    expect(crew(0)).toBe(2);
    expect(crew(3)).toBe(5);
    expect(crew(1, true)).toBe(3);
  });

  it.each([
    [UnitType.VEHICLE as const, 20, 9],
    [UnitType.VTOL as const, 30, 11],
    [UnitType.VEHICLE as const, 200, 45],
    [UnitType.SUPPORT_VEHICLE as const, 20, 0],
  ])('allow a %s of %i t at most %i', (unitType, tonnage, max) => {
    expect(maxExtraCrewSeats({ unitType, tonnage })).toBe(max);
  });

  it('take one item slot each', () => {
    const source = {
      tonnage: 5,
      equipment: [],
      movement: { jumpMP: 0 },
      engineType: 1,
      engineRating: 25,
      armorType: 0,
    };
    expect(combatVehicleSlotErrors({ ...source, extraCrewSeats: 6 })).toEqual(
      [],
    );
    expect(combatVehicleSlotErrors({ ...source, extraCrewSeats: 7 })).toEqual([
      'Not enough item slots available! Using 1 slot(s) too many.',
    ]);
  });

  it('cost 100 C-bills each before the price multipliers', () => {
    const design = {
      unitType: 'Vehicle',
      motionType: 'Tracked',
      tonnage: 20,
      techBase: 'INNER_SPHERE',
      engine: { type: 'FUSION', rating: 100 },
      armor: { type: 'STANDARD', byLocation: { FRONT: 10 } },
      equipment: [],
    };
    const price = (extraCrewSeats?: number) =>
      calculateUnitCost({ ...design, extraCrewSeats }, () => undefined)!.total;
    // Tracked: price times 1 + tons/100.
    expect(price(2) - price()).toBeCloseTo(240, 6);
  });
});
