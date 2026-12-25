/** What a vehicle's own state adds to every driving roll it makes. */
import { VTOLLocation } from '@/types/construction/UnitLocation';

import type { IStruckVehicle } from './vehicleAirborneCrash';

import { steeringPenalty } from './motiveDamage';
import { drivesWithVdni } from './spaModifiers/abilityModifiers';

/**
 * Steering damage, 1 with the commander or copilot hit, 2 with the driver hit
 * (Tank.java:1484-1502), 3 without the flight stabilizer
 * (VTOL.java:620-622), and -1 for a driver with a working VDNI
 * (Tank.java:1517-1525, VTOL.java:624-632).
 */
export function vehicleDrivingModifier({
  unit,
  vehicle,
}: IStruckVehicle): number {
  const rotor =
    unit.componentDamage?.vehicleCriticalsByLocation?.[VTOLLocation.ROTOR];
  return (
    steeringPenalty(vehicle.motive) +
    (vehicle.motive.commanderHits > 0 ? 1 : 0) +
    (vehicle.motive.driverHits > 0 ? 2 : 0) +
    (rotor?.flightStabilizerHit === true ? 3 : 0) +
    (drivesWithVdni(unit.abilities ?? [], unit.neuralInterfaceActive) ? -1 : 0)
  );
}
