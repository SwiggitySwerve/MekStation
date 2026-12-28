/**
 * What a vehicle's transport bays cost, after MegaMek 48fcb2f64
 * common/cost/CostCalculator.java:199-228 and common/bays/*.getCost. Troop
 * space is not a bay and costs nothing.
 */
import { computeSupportTransportWeights } from '@/utils/construction/vehicle/supportTransport';

/** Seats, per seat (StandardSeat/PillionSeat/EjectionSeatCargoBay.getCost). */
const PER_SEAT: Readonly<Record<string, number>> = {
  standardseats: 100,
  pillionseats: 10,
  ejectionseats: 25_000,
};

/** Quarters: [tons a person, price a person] (*QuartersCargoBay.java:66, getCost). */
export const QUARTERS: Readonly<Record<string, readonly [number, number]>> = {
  crewquarters: [7, 15_000],
  '1stclassquarters': [10, 30_000],
  '2ndclassquarters': [7, 15_000],
  steeragequarters: [5, 5_000],
};

/** Bays priced on their weight, rounded up to the ton (e.g. LiquidCargoBay.getCost). */
const PER_TON: Readonly<Record<string, number>> = {
  cargobay: 0,
  liquidcargobay: 100,
  insulatedcargobay: 250,
  refrigeratedcargobay: 200,
  livestockcargobay: 2_500,
  infantrybay: 15_000,
  battlearmorbay: 15_000,
};

/** Bays priced on their capacity (LightVehicleBay.getCost and its siblings). */
const PER_CUBICLE: Readonly<Record<string, number>> = {
  lightvehiclebay: 10_000,
  heavyvehiclebay: 10_000,
  superheavyvehiclebay: 20_000,
  mekbay: 20_000,
};

/** A file's `transporters` as C-bills; a bay it cannot price is named. */
export function vehicleBayCost(
  transporters: readonly string[],
  clan: boolean,
  unpriced: Set<string>,
): number {
  return transporters.reduce((sum, raw) => {
    const [type = '', amount, doorCount] = raw.toLowerCase().split(':');
    const size = Number(amount);
    if (type === 'troopspace' || type === 'battlearmorhandles - troopers')
      return sum;
    // A damaged line has no size to price.
    if (!(size >= 0)) {
      unpriced.add(`transport bay ${raw}`);
      return sum;
    }
    const seat = PER_SEAT[type];
    if (seat !== undefined) return sum + seat * Math.floor(size);
    const quarters = QUARTERS[type];
    if (quarters) return sum + quarters[1] * Math.floor(size / quarters[0]);
    // Each door adds 1000 (CostCalculator.java:209).
    const doors = 1_000 * Number(doorCount || 0);
    const cubicle = PER_CUBICLE[type];
    if (cubicle !== undefined) return sum + cubicle * Math.floor(size) + doors;
    const ton = PER_TON[type];
    if (ton !== undefined) {
      const { carryingSpace } = computeSupportTransportWeights([raw], clan);
      return sum + ton * Math.ceil(carryingSpace) + doors;
    }
    unpriced.add(`transport bay ${type}`);
    return sum;
  }, 0);
}
