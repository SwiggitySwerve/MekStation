import { mapAerospaceArmorType } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper.helpers';
/**
 * Aerospace, conventional and fixed-wing support fighters, after MegaMek
 * 48fcb2f64 common/cost: AeroCostCalculator ("ACC"),
 * ConvFighterCostCalculator ("CFCC") and FixedWingSupportCostCalculator.
 */
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { computeAerospaceEngineRating } from '@/utils/construction/aerospace/engineRating';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
  requiresPowerAmplifiers,
} from '@/utils/construction/vehicle/powerAmplifier';
import { getCatalogHeatNeutralWeaponHeat } from '@/utils/construction/vehicle/supportPayload';

import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  aeroEquipmentCost,
  aeroMounts,
  type IAeroEquipmentUnit,
} from './aeroEquipmentCost';
import {
  calculateAeroSupportCost,
  type IAeroSupportUnit,
} from './aeroSupportCost';
import { armorCost, engineCost } from './mechSystemCost';
import { tonsOf, wholeCents } from './mounts';

/** The parts of a canonical fighter file that its price is made from. */
export interface IAeroCostUnit extends IAeroEquipmentUnit {
  readonly subType: string;
  readonly tonnage: number;
  readonly isOmni?: boolean;
  readonly vstol?: boolean;
  readonly cockpit?: string;
  readonly movement?: { readonly safeThrust?: number };
  readonly fuel?: number;
  readonly structuralIntegrity?: number;
  readonly engine?: { readonly type?: string };
  readonly heatSinks?: { readonly type: string; readonly count: number };
  readonly componentTechBases?: {
    readonly chassis?: string;
    readonly armor?: string;
  };
  readonly armor?: {
    readonly type: string;
    readonly byArc?: Readonly<Record<string, number>>;
    /** Patchwork armor: the armor type number of each arc. */
    readonly typeByArc?: Readonly<Record<string, number>>;
  };
}

/** Armor and engine, priced as on a 'Mech; MegaMek derives the engine rating. */
function armorAndEngineCost(
  unit: IAeroCostUnit,
  family: 'aerospaceFighter' | 'conventionalFighter',
  unpriced: Set<string>,
): number {
  const { tonnage } = unit;
  const safeThrust = unit.movement?.safeThrust ?? Number.NaN;
  const rating = computeAerospaceEngineRating({
    family,
    tonnage,
    safeThrust,
    primitiveCockpit: unit.cockpit === 'PRIMITIVE',
  });
  const armorTechBase = mapTechBase(
    unit.componentTechBases?.armor ?? unit.techBase,
  );
  return (
    engineCost(
      {
        tonnage,
        techBase: unit.techBase,
        engine:
          rating === undefined || unit.engine?.type === undefined
            ? undefined
            : { type: unit.engine.type, rating },
      },
      unpriced,
    ) +
    armorCost(
      {
        techBase: unit.componentTechBases?.armor ?? unit.techBase,
        armor: {
          // The fighter's ferro-aluminum names, as the unit loader reads them.
          type:
            unit.armor?.type === undefined
              ? 'unknown'
              : /ferro_aluminum/i.test(unit.armor.type)
                ? mapAerospaceArmorType(unit.armor.type, armorTechBase)
                : unit.armor.type,
          allocation: unit.armor?.byArc,
          typeByLocation: unit.armor?.typeByArc,
        },
      },
      unpriced,
    )
  );
}

/** ACC:47-95. */
function aerospaceFighterParts(
  unit: IAeroCostUnit,
  unpriced: Set<string>,
): number {
  const sinks = unit.heatSinks;
  if (!sinks) unpriced.add('heat sinks');
  return (
    200_000 +
    50_000 +
    2_000 * unit.tonnage +
    50_000 * (unit.structuralIntegrity ?? 0) +
    (25_000 + 10 * unit.tonnage) +
    (200 * (unit.fuel ?? 0)) / 80 +
    (sinks?.type === 'SINGLE' ? 2_000 : 6_000) * (sinks?.count ?? 0)
  );
}

/** CFCC:49-104: heat sinks for the heat it makes, and power amplifiers. */
function conventionalFighterParts(
  unit: IAeroCostUnit,
  unpriced: Set<string>,
): number {
  const weapons = aeroMounts(unit).mounts.filter(({ weapon }) => weapon);
  const heat = weapons.reduce(
    (sum, { entry }) =>
      sum + ((entry && getCatalogHeatNeutralWeaponHeat(entry)) ?? 0),
    // Stealth armor makes 10 heat (verifier/TestEntity.java:945-1000).
    /stealth/i.test(unit.armor?.type ?? '') ? 10 : 0,
  );
  const engine = mapEngineType(
    unit.engine?.type ?? '',
    mapTechBase(unit.techBase),
  );
  const amplified = requiresPowerAmplifiers(engine)
    ? weapons.filter(
        ({ entry }) =>
          entry?.category === 'Energy' &&
          isPowerAmplifierEnergyWeapon({
            ...entry,
            category: EquipmentCategory.ENERGY_WEAPON,
          }),
      )
    : [];
  const { tonnage } = unit;
  return (
    4_000 * (Math.ceil(tonnage / 5) / 2) +
    (unit.vstol ? 5_000 * (Math.ceil(tonnage / 10) / 2) : 0) +
    4_000 * (unit.structuralIntegrity ?? 0) +
    (25_000 + 10 * tonnage) +
    (200 * (unit.fuel ?? 0)) / 160 +
    2_000 * heat +
    20_000 * computePowerAmplifierWeight(tonsOf(amplified, unpriced))
  );
}

/** A fighter of either kind, with its weight and Omni multiplier. */
function fighterCost(
  unit: IAeroCostUnit,
  family: 'aerospaceFighter' | 'conventionalFighter',
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const clan = (unit.componentTechBases?.chassis ?? unit.techBase) === 'CLAN';
  const parts =
    (family === 'aerospaceFighter'
      ? aerospaceFighterParts(unit, unpriced)
      : conventionalFighterParts(unit, unpriced)) +
    armorAndEngineCost(unit, family, unpriced) +
    aeroEquipmentCost(unit, clan, priceOf, unpriced);
  // Aero.java:1801-1807, ConvFighter.java:140-148.
  const multiplier = (unit.isOmni ? 1.25 : 1) * (1 + unit.tonnage / 200);
  return {
    total: wholeCents(parts * multiplier),
    unpriced: Array.from(unpriced),
  };
}

/** Undefined for a design that is not a fighter. */
export function calculateAeroCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  const unit = design as IAeroCostUnit;
  switch (unit.subType) {
    case 'AerospaceFighter':
      return fighterCost(unit, 'aerospaceFighter', priceOf);
    case 'ConventionalFighter':
      return fighterCost(unit, 'conventionalFighter', priceOf);
    case 'FixedWingSupport':
      return calculateAeroSupportCost(design as IAeroSupportUnit, priceOf);
    default:
      return undefined;
  }
}
