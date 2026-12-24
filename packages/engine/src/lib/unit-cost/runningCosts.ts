/**
 * What a design costs a month in peacetime, after MekHQ e7adc2c6f
 * unit/Unit.java ("Unit"): spare parts, training ammunition and fuel.
 * The campaign's options and the force's hydrogen credit are applied by
 * `lib/finances/peacetimeCost.ts`.
 */
import type { IUnitRunningCosts } from '@/types/campaign/UnitCombatState';

import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import {
  EngineType,
  isFusionEngineType,
  VehicleOnlyEngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { computeInfantryCarryingWeightFromContract } from '@/utils/construction/infantry/carryingWeight';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';
import {
  computeSupportVehicleEngineWeight,
  computeVehicleEngineWeight,
} from '@/utils/construction/vehicle/engine';

import type { EquipmentPriceLookup } from './priceLookup';

import { catalogPrice } from './catalogPrice';
import { fullAmmunitionLoadPrice } from './runningAmmunition';
import { unitRunningTechnology } from './runningTechnology';
import { vehicleMotion } from './vehicleCost';

/** The parts of a unit file or saved design that the running costs read. */
interface IRunningDesign {
  readonly unitType?: string;
  readonly subType?: string;
  readonly tonnage?: number;
  readonly techBase: string;
  readonly motionType?: string;
  readonly motiveType?: string;
  readonly engine?: { readonly type?: string; readonly rating?: number };
  readonly fuel?: number;
  readonly designType?: string;
  readonly movement?: { readonly cruiseMP?: number };
  readonly engineTechRating?: number;
  readonly squadSize?: number;
  readonly platoon?: { readonly squadSize: number };
  readonly numberOfSquads?: number;
}

type IFuelUse = Pick<
  IUnitRunningCosts,
  'fuel' | 'hydrogenUsed' | 'hydrogenMade'
>;

/** Tons of hydrogen a fusion engine makes in 28 days (Accountant.java:907-950). */
const HYDROGEN_MADE = 280;

/** C-bills a ton of fuel a vehicle or conventional fighter burns (Unit.java:9334-9367). */
const COMBUSTION_TON = 1_000;
const FUEL_CELL_TON = 15_000;

/** The engine a file names; a vehicle-only engine is never fusion. */
function engineOf(unit: IRunningDesign): VehicleEngineType | undefined {
  const source = unit.engine?.type?.toUpperCase();
  if (source === undefined) return undefined;
  return (
    Object.values(VehicleOnlyEngineType).find(
      (one) => one.toUpperCase() === source,
    ) ?? mapEngineType(source, mapTechBase(unit.techBase))
  );
}

/** A vehicle's installed engine tons (`Engine.getWeightEngine`). */
function vehicleEngineTons(
  unit: IRunningDesign,
  type: VehicleEngineType,
  support: boolean,
): number {
  const rating = unit.engine?.rating ?? Number.NaN;
  const tonnage = unit.tonnage ?? Number.NaN;
  const { motion } = vehicleMotion(unit.motionType ?? '', new Set<string>());
  return support
    ? computeSupportVehicleEngineWeight(rating, type, {
        tonnage,
        motionType: motion,
        cruiseMP: unit.movement?.cruiseMP ?? 0,
        engineTechRating: unit.engineTechRating,
      })
    : computeVehicleEngineWeight(rating, type, {
        tonnage,
        motionType: motion,
      });
}

/**
 * A 'Mech's or vehicle's fuel: only a combustion engine or fuel cell pays, by
 * a tenth of the engine's weight, or a support tank's by its fuel tonnage
 * (Unit.java:9338-9367). Undefined when the engine or that tonnage is unknown.
 */
function groundFuel(
  unit: IRunningDesign,
  kind: 'mech' | 'vehicle' | 'supportVehicle',
): IFuelUse | undefined {
  const type = engineOf(unit);
  if (type === undefined) return undefined;
  if (isFusionEngineType(type)) return { fuel: 0, hydrogenMade: HYDROGEN_MADE };
  const perTon =
    type === EngineType.ICE
      ? COMBUSTION_TON
      : type === EngineType.FUEL_CELL
        ? FUEL_CELL_TON
        : undefined;
  if (perTon === undefined) return { fuel: 0 };
  // A support VTOL is a VTOL to MekHQ, not a SupportTank.
  const supportTank =
    kind === 'supportVehicle' && !/vtol/i.test(unit.motionType ?? '');
  // A tenth of the engine's weight, divided last so whole C-bills stay whole.
  const tons = supportTank
    ? unit.fuel
    : kind === 'mech'
      ? calculateEngineWeight(
          unit.engine?.rating ?? Number.NaN,
          type as EngineType,
        )
      : vehicleEngineTons(unit, type, kind === 'supportVehicle');
  // A support vehicle may carry no fuel at all (Air Car), and then pays none.
  return tons === undefined || !(tons >= 0)
    ? undefined
    : { fuel: (tons * perTon * 4) / (supportTank ? 1 : 10) };
}

/**
 * Aerospace fighters burn four times their fuel tonnage in hydrogen, and so do
 * fusion conventional fighters; other conventional fighters pay 1000 a ton four
 * times; fixed-wing support craft pay nothing (Unit.java:9274-9289, :9334).
 */
function fighterFuel(unit: IRunningDesign): IFuelUse | undefined {
  const sub = unit.subType ?? unit.unitType?.replace(/[^A-Za-z]/g, '') ?? '';
  const type = engineOf(unit);
  if (type === undefined) return undefined;
  const made = isFusionEngineType(type) ? { hydrogenMade: HYDROGEN_MADE } : {};
  if (sub === 'FixedWingSupport') return { fuel: 0, ...made };
  if (unit.fuel === undefined) return undefined;
  const conventional = sub === 'ConventionalFighter';
  // Fuel points a ton: Aero.java:1067-1094, ConvFighter.java:94-96.
  const perTon = conventional ? 160 : 80;
  const tons = Math.round((2 * unit.fuel) / perTon) / 2;
  return conventional && !isFusionEngineType(type)
    ? { fuel: tons * 4 * COMBUSTION_TON }
    : { fuel: 0, hydrogenUsed: tons * 4, ...made };
}

/** Tons a DropShip burns a day, by the weight it is under (Unit.java:9304-9327). */
const DROPSHIP_BURN: readonly (readonly [below: number, tons: number])[] = [
  [1_000, 1.84],
  [4_000, 2.82],
  [9_000, 3.37],
  [20_000, 4.22],
  [30_000, 6.52],
  [40_000, 7.71],
  [50_000, 7.74],
  [70_000, 8.37],
  [Number.POSITIVE_INFINITY, 8.83],
];

/** Tons a JumpShip, WarShip or station burns a day (Unit.java:9335-9345). */
const JUMPSHIP_BURN: readonly (readonly [below: number, tons: number])[] = [
  [50_000, 2.82],
  [100_000, 9.77],
  [200_000, 19.75],
  [Number.POSITIVE_INFINITY, 39.52],
];

/**
 * A spacecraft's hydrogen a month (Unit.java:9296-9351). MegaMek gives these
 * no fusion engine (SmallCraft.java:130, BLKJumpshipFile.java:160), so they
 * make none.
 */
function craftFuel(
  unit: IRunningDesign,
  kind: string,
  tonnage: number,
): IFuelUse {
  const burn = (table: typeof DROPSHIP_BURN) =>
    table.find(([below]) => tonnage < below)![1];
  const perDay =
    kind === 'dropShip'
      ? unit.designType?.toUpperCase() === 'MILITARY'
        ? 1.84
        : burn(DROPSHIP_BURN)
      : kind === 'smallCraft'
        ? 1.84
        : burn(JUMPSHIP_BURN);
  const days = kind === 'jumpShip' || kind === 'spaceStation' ? 3 : 15;
  return { fuel: 0, hydrogenUsed: perDay * days };
}

/** A platoon's spare parts, by how it moves (Unit.java:9040-9060). */
function infantryParts(unit: IRunningDesign): number | undefined {
  const motion = unit.motionType?.toUpperCase() ?? '';
  if (motion === 'FOOT') return 3 * 0.002 * 10_000;
  if (motion === 'JUMP') return 4 * 0.002 * 10_000;
  if (motion === 'MOTORIZED') return 6 * 0.002 * 10_000;
  const mount =
    motion === 'BEAST' ? parseInfantryMount(unit.motiveType ?? '') : undefined;
  if (mount?.movementMode === 'INF_LEG') return 3 * 0.002 * 10_000;
  // Older files state the squads beside the platoon, not in one record.
  const platoon = unit.platoon ?? {
    squadSize: unit.squadSize,
    squadCount: unit.numberOfSquads,
  };
  const weight = computeInfantryCarryingWeightFromContract({
    ...unit,
    platoon,
  } as unknown as Parameters<
    typeof computeInfantryCarryingWeightFromContract
  >[0]);
  if (!weight.available) return undefined;
  const mechanized = /^(HOVER|WHEELED|TRACKED|VTOL|SUBMARINE)$/.test(motion);
  return weight.weightDesign * (mechanized ? 0.001 : 0.002) * 10_000;
}

/** Spare parts and fuel by kind; undefined for what is no unit MekHQ keeps. */
function partsAndFuel(
  unit: IRunningDesign,
  kind: string,
): ({ readonly spareParts: number } & IFuelUse) | undefined {
  if (kind === 'infantry') {
    // An infantry platoon or battle armor squad has no engine, so no fuel
    // (Unit.java:9255-9258).
    const spareParts = infantryParts(unit);
    return spareParts === undefined ? undefined : { spareParts, fuel: 0 };
  }
  if (kind === 'battleArmor') {
    // The squad weighs a ton a suit (BattleArmor.java:1392-1399).
    const suits = unit.squadSize ?? unit.platoon?.squadSize;
    return suits === undefined
      ? undefined
      : { spareParts: suits * 0.001 * 10_000, fuel: 0 };
  }
  const { tonnage } = unit;
  if (typeof tonnage !== 'number') return undefined;
  // Spare parts per ton (Unit.java:9028-9039).
  const withFuel = (perThousand: number, fuel: IFuelUse | undefined) =>
    fuel && { spareParts: tonnage * perThousand, ...fuel };
  switch (kind) {
    case 'mech':
      return withFuel(10, groundFuel(unit, 'mech'));
    case 'vehicle':
    case 'supportVehicle':
      return withFuel(8, groundFuel(unit, kind));
    case 'fighter':
      return withFuel(15, fighterFuel(unit));
    case 'smallCraft':
    case 'dropShip':
      return withFuel(15, craftFuel(unit, kind, tonnage));
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation':
      return withFuel(1.5, craftFuel(unit, kind, tonnage));
    case 'protoMech':
      // No spare parts value and no fuel; always a fusion engine
      // (BLKProtoMekFile.java:95).
      return { spareParts: 0, fuel: 0, hydrogenMade: HYDROGEN_MADE };
    default:
      return undefined;
  }
}

/**
 * A month's running costs of a unit file or saved design, or undefined when
 * MekHQ keeps no such unit or the facts it needs are not there.
 */
export function unitRunningCosts(
  design: object,
  priceOf: EquipmentPriceLookup = catalogPrice,
): IUnitRunningCosts | undefined {
  const unit = design as IRunningDesign;
  const kind = unitPriceGroup(design).split('/')[0] ?? '';
  const known = partsAndFuel(unit, kind);
  if (!known) return undefined;
  const technology = unitRunningTechnology(design, kind, engineOf(unit));
  // A quarter of one full load a month (Unit.java:9127-9137).
  return {
    ...known,
    ...(technology && { technology }),
    ammunition: fullAmmunitionLoadPrice(design, kind, priceOf) * 0.25,
  };
}
