/**
 * Item prices that depend on the unit they are mounted on, after MegaMek
 * 48fcb2f64 common/equipment/MiscType.java.
 */
import { standardEquipmentCost } from '@/services/equipment/EquipmentCalculatorService';
import { TechBase } from '@/types/enums/TechBase';

import type { IMechCostUnit } from './mechCostSlots';

interface IVariableContext {
  readonly unit: IMechCostUnit;
  readonly location: string;
  readonly size: number | undefined;
  /** Tons of weapons a targeting computer aims. */
  readonly aimedTons: number;
  /** Tons in the turret at a location; undefined when a weight is unknown. */
  readonly turretTons: (location: string) => number | undefined;
}

/** A price, or undefined when the unit file does not give what it needs. */
type VariablePrice = (context: IVariableContext) => number | undefined;

/** The engine's formula price of one item on this unit. */
function formulaPrice(
  id: Parameters<typeof standardEquipmentCost>[0],
  unit: IMechCostUnit,
  techBase?: TechBase,
  aimed = 0,
): number {
  return standardEquipmentCost(
    id,
    {
      tonnage: unit.tonnage,
      engineRating: unit.engine?.rating ?? 0,
      directFireWeaponTonnage: aimed,
    },
    techBase,
  );
}

/**
 * Prices that depend on the unit (MiscType.java:907-1086 at 48fcb2f64), by slot
 * name. Those with an engine formula come from VARIABLE_EQUIPMENT_FORMULAS.
 */
export const VARIABLE_PRICES: ReadonlyArray<readonly [RegExp, VariablePrice]> =
  [
    [/^ismasc$/, ({ unit }) => formulaPrice('masc-is', unit)],
    [/^clmasc$/, ({ unit }) => formulaPrice('masc-clan', unit)],
    [/^supercharger$/, ({ unit }) => formulaPrice('supercharger', unit)],
    [
      /^istargetingcomputer$/,
      ({ unit, aimedTons }) =>
        formulaPrice('targeting-computer-is', unit, undefined, aimedTons),
    ],
    [
      /^cltargetingcomputer$/,
      ({ unit, aimedTons }) =>
        formulaPrice('targeting-computer-clan', unit, undefined, aimedTons),
    ],
    [/^hatchet$/, ({ unit }) => formulaPrice('hatchet', unit)],
    [/^sword$/, ({ unit }) => formulaPrice('sword', unit)],
    [
      /^retractableblade$/,
      ({ unit }) => formulaPrice('retractable-blade', unit),
    ],
    [/^(is)?lance$/, ({ unit }) => formulaPrice('lance', unit)],
    [/^spikes$/, ({ unit }) => Math.ceil(unit.tonnage * 50)],
    [/^(is)?claws?$/, ({ unit }) => formulaPrice('claw', unit)],
    [/^talons$/, ({ unit }) => formulaPrice('talons', unit)],
    [
      /^(is)?aes$/,
      ({ unit, location }) =>
        Math.ceil(unit.tonnage * (location.includes('LEG') ? 700 : 500)),
    ],
    [
      /^ispartialwing$/,
      ({ unit }) => formulaPrice('partial-wing', unit, TechBase.INNER_SPHERE),
    ],
    [
      /^clpartialwing$/,
      ({ unit }) => formulaPrice('partial-wing', unit, TechBase.CLAN),
    ],
    [/^environmentalsealingmech$/, ({ unit }) => 225 * unit.tonnage],
    [/^tracks$/, ({ unit }) => trackPrice(unit, 500)],
    [/^quadveewheels$/, ({ unit }) => trackPrice(unit, 750)],
    [/^communicationsequipment/, ({ size }) => (size ?? 0) * 10_000],
    // A turret costs 10000 a ton. A head turret is installed in the center torso
    // but carries the head's weapons (MiscType.java:544-567).
    [
      /^is(quad|shoulder|head)turret$/,
      ({ location, turretTons }) => {
        const tons = turretTons(location);
        return tons === undefined ? undefined : tons * 10_000;
      },
    ],
    // 10% of the unit's tons plus half a ton (MiscType.java:728).
    [
      /^isdroneoperatingsystem$/,
      ({ unit }) => (unit.tonnage / 10 + 0.5) * 10_000 + 5_000,
    ],
    // Not in the catalog (MiscType.java:12436).
    [/^lamfueltank$/, () => 200],
    // A tenth of the unit, to the next ton (MiscType.java:849).
    [/^ramplate$/, ({ unit }) => Math.ceil(unit.tonnage / 10) * 10_000],
  ];

/** MiscType.java:985-988: tracks and QuadVee wheels. */
function trackPrice(unit: IMechCostUnit, rate: number): number {
  return Math.ceil((rate * (unit.engine?.rating ?? 0) * unit.tonnage) / 75);
}
