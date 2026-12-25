/**
 * The price of a large craft's transport bays, from common/bays/*.java and
 * the bay loop of common/cost/DropShipCostCalculator.java:57-72 (48fcb2f64).
 */
import type { ILargeCraftUnit } from './largeCraftUnit';

type BayPrice = (size: number, arts: boolean) => number;

/** A price for each whole cubicle or seat; automated tech adds a million. */
const each =
  (rate: number, automated = 0): BayPrice =>
  (size, arts) =>
    rate * Math.floor(size) + (arts ? automated : 0);
/**
 * A price for each ton of the bay, rounded up. The file gives the cargo a bay
 * holds, `holds` of each ton of bay (LiquidCargoBay.java and its kin).
 */
const perTon =
  (rate: number, holds = 1): BayPrice =>
  (size) =>
    rate * Math.ceil(size / holds);
/** Cargo bays are free. Quarters cost nothing here: see `quartersCost`. */
const free: BayPrice = () => 0;

const BAY_PRICES: Readonly<Record<string, BayPrice>> = {
  bay: free,
  cargobay: free,
  crewquarters: free,
  steeragequarters: free,
  '2ndclassquarters': free,
  '1stclassquarters': free,
  liquidcargobay: perTon(100, 0.91),
  refrigeratedcargobay: perTon(200, 0.87),
  insulatedcargobay: perTon(250, 0.87),
  livestockcargobay: perTon(2_500, 0.83),
  asfbay: each(20_000, 1_000_000),
  smallcraftbay: each(20_000),
  mekbay: each(20_000),
  lightvehiclebay: each(10_000),
  heavyvehiclebay: each(10_000),
  superheavyvehiclebay: each(20_000),
  protomekbay: perTon(10_000),
  // common/units/DropShuttleBay.java:151, NavalRepairFacility.java:249.
  dropshuttlebay: () => 150_000_000,
  navalrepairpressurized: each(10_000, 1_000_000),
  navalrepairunpressurized: each(5_000, 1_000_000),
  pillionseats: each(10),
  standardseats: each(100),
  ejectionseats: each(25_000),
};

interface ITransporter {
  readonly kind: string;
  readonly arts: boolean;
  /** The file's bay number; '' or -1 when it sets none. */
  readonly bay: string;
  readonly size: number;
  readonly doors: number;
  readonly platoon: string;
  readonly flags: number;
}

/** A file's transporters, as "kind:size:doors:..." (BLKFile.java:1549-1558). */
export function transporters(
  unit: Pick<ILargeCraftUnit, 'transporters'>,
): ITransporter[] {
  return (unit.transporters ?? []).map((line) => {
    const [
      name = '',
      size = '',
      doors = '',
      bay = '',
      platoon = '',
      ,
      flags = '',
    ] = line.toLowerCase().split(':');
    const kind = name.replace(/^arts/, '');
    return {
      kind,
      arts: kind !== name,
      bay,
      size: Number(size) || 0,
      doors: Number(doors) || 0,
      platoon,
      flags: Number(flags) || 0,
    };
  });
}

/** Tons a platoon by its movement (common/bays/BayType.java infantry rows). */
const FOOT_TONS = 5;
const PLATOON_TONS: Readonly<Record<string, number>> = {
  foot: FOOT_TONS,
  jump: 6,
  motorized: 7,
  mechanized: 8,
};

/**
 * A small craft pays 15000 a ton of troop bay; large craft do not
 * (InfantryBay.java:183, BattleArmorBay.java:194). An infantry bay's size is in
 * platoons and a battle armor bay's in squads of 4, 5 (Clan) or 6 troopers,
 * two tons a trooper.
 */
function troopBayCost({
  kind,
  size,
  platoon,
  flags,
}: ITransporter): number | undefined {
  const tons =
    kind === 'infantrybay'
      ? size * (PLATOON_TONS[platoon] ?? FOOT_TONS)
      : kind === 'battlearmorbay'
        ? // The flags are a bit map: 1 ComStar, 2 Clan (BLKFile.java:110-112).
          size * 2 * (flags & 2 ? 5 : flags & 1 ? 6 : 4)
        : undefined;
  return tons === undefined ? undefined : 15_000 * Math.ceil(tons);
}

/** Every bay, and 1000 for each bay door. */
export function bayCost(
  unit: ILargeCraftUnit,
  unpriced: Set<string>,
  large = true,
): number {
  if (!unit.transporters) unpriced.add('transport bays');
  let cost = 0;
  for (const bay of transporters(unit)) {
    const { kind, arts, size, doors } = bay;
    // Neither is a bay.
    if (kind === 'dockingcollar' || kind === 'troopspace') continue;
    const troops = troopBayCost(bay);
    const price =
      troops === undefined
        ? BAY_PRICES[kind]?.(size, arts)
        : large
          ? 0
          : troops;
    if (price === undefined) unpriced.add(`bay ${kind}`);
    cost += (price ?? 0) + 1_000 * doors;
  }
  return cost;
}

/**
 * Docking collars; for the jump drive a drop shuttle bay counts as two
 * (common/units/Entity.java:10404-10412).
 */
export function docks(unit: ILargeCraftUnit, forDrive = false): number {
  return transporters(unit).reduce(
    (sum, { kind }) =>
      sum +
      (kind === 'dockingcollar'
        ? 1
        : forDrive && kind === 'dropshuttlebay'
          ? 2
          : 0),
    0,
  );
}

/**
 * Price a berth and tons a berth (common/bays/*QuartersCargoBay.java). Only a
 * small craft pays for quarters (common/cost/CostCalculator.java:193-222).
 */
const QUARTERS: Readonly<Record<string, readonly [number, number]>> = {
  crewquarters: [15_000, 7],
  steeragequarters: [5_000, 5],
  '2ndclassquarters': [15_000, 7],
  '1stclassquarters': [30_000, 10],
};

export function quartersCost(unit: ILargeCraftUnit): number {
  return transporters(unit).reduce((sum, { kind, size }) => {
    const [rate, tons] = QUARTERS[kind] ?? [0, 1];
    return sum + rate * Math.floor(size / tons);
  }, 0);
}
