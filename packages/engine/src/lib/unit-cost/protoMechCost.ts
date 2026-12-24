import { isProtoQuadMeleeKey } from '@/utils/construction/protomech/systemEquipment';

/**
 * The C-bill price of a canonical ProtoMech, after MegaMek 48fcb2f64
 * common/cost/ProtoMekCostCalculator.java ("PCC").
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { engineCost } from './mechSystemCost';
import {
  mountsCost,
  mountsOf,
  wholeCents,
  type IMountingUnit,
  type IUnitMount,
} from './mounts';
import { FREE_NAMES } from './unpricedItems';

/** The parts of a canonical ProtoMech file that its price is made from. */
export interface IProtoMechCostUnit extends IMountingUnit {
  readonly tonnage: number;
  readonly isGlider?: boolean;
  readonly isQuad?: boolean;
  readonly movement?: {
    readonly cruiseMP?: number;
    readonly jumpMP?: number;
  };
  readonly armor?: {
    readonly type: string;
    readonly byLocation?: Readonly<Record<string, number>>;
  };
}

/** Per armor point (common/equipment/ArmorType.java:1385,1402). */
const ARMOR_POINT_COST: Readonly<Record<string, number>> = {
  STANDARD_PROTOMEK: 625,
  ELECTRIC_DISCHARGE: 1_250,
};

/** common/verifier/TestProtoMek.java:548-563. */
function engineRating(walk: number, tons: number, efficient: boolean): number {
  const rating = Math.trunc(
    (Math.ceil(walk * 1.5) - (efficient ? 2 : 0)) * tons,
  );
  return rating > 40 ? Math.ceil(rating / 5) * 5 : rating;
}

/** What an item priced from the unit costs; undefined for any other item. */
function variablePrice(
  { key }: IUnitMount,
  rating: number,
  tonnage: number,
  priceOf: EquipmentPriceLookup,
): number | undefined {
  // Unit files write `ProtoQuadMeleeSystem`, which names no catalog entry.
  if (isProtoQuadMeleeKey(key))
    return priceOf('protomech-quad-melee-system', 'equipment');
  // The EI interface is built in (CostCalculator.java:160-164), an armor slot
  // is paid for by the armor points (:142) and jump jets by jump MP below.
  if (key === 'eiinterface' || /electricdischarge|jumpjet/.test(key)) return 0;
  // MiscType.java:933-937.
  if (key === 'clmyomerbooster')
    return Math.round(rating * 1_000 * tonnage * Math.fround(0.025));
  // A fifth of the unit's tons, at 50000 a ton (MiscType.java:505, 996).
  if (key === 'protomechpartialwing')
    return Math.ceil((Math.round(tonnage * 200) / 1_000) * 50_000);
  return undefined;
}

/** Price a ProtoMech; `priceOf` supplies the equipment catalog's prices. */
export function calculateProtoMechCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unit = design as IProtoMechCostUnit;
  const unpriced = new Set<string>();
  const { tonnage, isGlider, isQuad } = unit;
  const walk = unit.movement?.cruiseMP;
  if (walk === undefined) unpriced.add('engine');
  const rating = engineRating(walk ?? 0, tonnage, !!(isGlider || isQuad));
  const mounts = mountsOf(unit);
  const wing = mounts.some(({ key }) => key === 'protomechpartialwing');
  // Jump MP with the wing's bonus in a standard atmosphere (ProtoMek.java:470-491).
  const jump = (unit.movement?.jumpMP ?? 0) + (wing ? 2 : 0);
  // Every point of energy weapon heat takes a sink (PCC:96-103).
  const sinks = mounts.reduce(
    (sum, { entry }) =>
      sum +
      (entry?.category === 'Energy' && 'heat' in entry
        ? Number(entry.heat)
        : 0),
    0,
  );
  const perPoint = ARMOR_POINT_COST[unit.armor?.type ?? ''];
  if (!perPoint) unpriced.add(`armor ${unit.armor?.type ?? 'unknown'}`);
  const points = Object.values(unit.armor?.byLocation ?? {}).reduce(
    (sum, value) => sum + value,
    0,
  );
  const parts =
    // Cockpit and life support (PCC:51-59).
    (tonnage >= 10 ? 800_000 : 500_000) +
    75_000 +
    // Sensors, musculature, arm and leg actuators (PCC:61-85).
    (2_000 + 2_000 + 360 + 540) * tonnage +
    (isGlider ? 600 : isQuad ? 500 : 400) * tonnage +
    engineCost(
      { techBase: unit.techBase, tonnage, engine: { type: 'Fusion', rating } },
      unpriced,
    ) +
    tonnage * jump * jump * 200 +
    2_000 * sinks +
    points * (perPoint ?? 0) +
    mountsCost(
      mounts.filter(({ key }) => !FREE_NAMES.protoMechRounds.test(key)),
      (mount) => variablePrice(mount, rating, tonnage, priceOf),
      priceOf,
      unpriced,
    );
  return {
    // ProtoMek.java:1039-1041.
    total: wholeCents(parts * (1 + tonnage / 100)),
    unpriced: Array.from(unpriced),
  };
}
