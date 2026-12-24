import { barRatingFromArmorCode } from '@/types/construction/SupportArmorCodes';

import {
  ceilSupportWeight,
  ceilSupportComponent,
  roundSupportComponentWeight,
} from './supportRounding';
export { ceilSupportWeight } from './supportRounding';
import type {
  ISupportVehicle,
  IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import { decodeBlkVehicleEngine } from '@/services/conversion/blkEngineIdentity';
import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { constructionAllocation } from '../roundedMass';
import {
  computeVehicleArmorWeight,
  getSupportVehicleBarArmorWeight,
  resolveVehicleClanArmor,
} from './armor';
import {
  FIXED_WING_SUPPORT_MOTION,
  computeSupportVehicleEngineWeight,
  getSupportVehicleSizeIndex,
  isSmallSupportVehicle,
  type SupportVehicleMotionKind,
} from './engine';
import {
  computeSupportPatchworkArmorWeight,
  supportPatchworkPointsPerTon,
} from './supportPatchworkArmor';
import {
  computeSupportPayloadWeights,
  type SupportPayloadUnitInput,
  type SupportRegistryMass,
} from './supportPayload';
import { computeSupportTransportWeights } from './supportTransport';

// MegaMek 48fcb2f64a1b TestSupportVehicle.java:90-121 & FixedWingSupport.java:337-345.
const NAVAL_BASE = [0.12, 0.15, 0.17] as const;
const RAIL_BASE = [0.15, 0.2, 0.3] as const;
const BASE: Record<
  SupportVehicleMotionKind,
  readonly [number, number, number]
> = {
  Tracked: [0.13, 0.15, 0.25],
  Wheeled: [0.12, 0.15, 0.18],
  Hover: [0.2, 0.25, 0.3],
  VTOL: [0.2, 0.25, 0.3],
  Naval: NAVAL_BASE,
  Hydrofoil: NAVAL_BASE,
  Submarine: NAVAL_BASE,
  WiGE: [0.12, 0.15, 0.17],
  Rail: RAIL_BASE,
  Maglev: RAIL_BASE,
  [FIXED_WING_SUPPORT_MOTION]: [0.08, 0.1, 0.15],
};
// TestSupportVehicle.java:539-545; A through F.
const TECH = [1.6, 1.3, 1.15, 1, 0.85, 0.66];
// TestSupportVehicle.java:258-294; aliases: MiscType.java:10297-10790.
const MODS: Readonly<Record<string, number>> = {
  amphibious: 1.75,
  armored: 1.5,
  bicycle: 0.75,
  convertible: 1.1,
  dunebuggy: 1.5,
  environmentalsealing: 2,
  externalpowerpickup: 1.1,
  hydrofoil: 1.7,
  monocycle: 0.5,
  offroad: 1.5,
  omni: 1,
  prop: 1.2,
  propellerdriven: 1.2,
  snowmobile: 1.75,
  stol: 1.5,
  submersible: 1.8,
  tractor: 1.2,
  trailer: 0.8,
  ultralight: 0.5,
  vstol: 2,
};
function normalizeChassisModKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^(clan|is|cl)/, '')
    .replace(/^svchassismod/, '')
    .replace(/^sv/, '')
    .replace(/(chassismod|chassis)$/, '');
}

function chassisMultiplier(name: string): number | undefined {
  return MODS[normalizeChassisModKey(name)];
}

/** Shared Prop / Propeller-Driven chassis mod detector (FixedWingSupport.java:153-155). */
export function isSupportPropChassisMod(name: string): boolean {
  const key = normalizeChassisModKey(name);
  return key === 'prop' || key === 'propellerdriven';
}

export interface SupportStructureContext {
  tonnage: number;
  motionType: SupportVehicleMotionKind;
  structuralTechRating?: number;
  equipment: readonly Pick<IVehicleMountedEquipment, 'equipmentId'>[];
}
/**
 * The structure's tons before any rounding, multiplied in the order of
 * SupportVeeStructure.java:123 (48fcb2f64): base, tech rating, the product of
 * the chassis mods, tonnage. The price rounds this down.
 */
export function unroundedSupportStructureWeight(
  state: SupportStructureContext,
): number {
  const base =
    BASE[state.motionType][
      getSupportVehicleSizeIndex(state.tonnage, state.motionType)
    ];
  const mods = state.equipment.reduce(
    (all, mount) => all * (chassisMultiplier(mount.equipmentId) ?? 1),
    1,
  );
  return (
    base * (TECH[state.structuralTechRating ?? 3] ?? 1) * mods * state.tonnage
  );
}

/** TestSupportVehicle.java:778-797: multiply every installed mod, then ceil. */
export function computeSupportStructureWeight(
  state: SupportStructureContext,
): number {
  let weight =
    state.tonnage *
    BASE[state.motionType][
      getSupportVehicleSizeIndex(state.tonnage, state.motionType)
    ];
  weight *= TECH[state.structuralTechRating ?? 3] ?? 1;
  for (const mount of state.equipment)
    weight *= chassisMultiplier(mount.equipmentId) ?? 1;
  return ceilSupportComponent(weight, state.tonnage);
}

/** Structural input shared by ground SupportVehicle and FixedWingSupport. */
export type SupportVehicleWeightInput = SupportPayloadUnitInput &
  Pick<
    ISupportVehicle,
    | 'structuralTechRating'
    | 'engineRating'
    | 'engineTechRating'
    | 'armorType'
    | 'armorTechLevel'
    | 'armorSourceError'
    | 'totalArmorPoints'
    | 'barRating'
    | 'armorTechRating'
    | 'patchworkArmors'
    | 'patchworkArmorError'
    | 'fuelTonnage'
    | 'transporters'
    | 'techBase'
  > & {
    readonly motionType: SupportVehicleMotionKind;
    readonly movement: { readonly cruiseMP: number };
  };

/** Armor-weight input shared by ground SupportVehicle, FixedWingSupport, and support armor rules. */
export type SupportArmorWeightInput = Pick<
  ISupportVehicle,
  | 'armorType'
  | 'armorTechLevel'
  | 'armorSourceError'
  | 'totalArmorPoints'
  | 'patchworkArmors'
  | 'patchworkArmorError'
  | 'techBase'
  | 'tonnage'
> & {
  readonly armorTechRating?: number;
};

export function computeSupportArmorWeight(unit: SupportArmorWeightInput): {
  readonly armor: number;
  readonly unresolved: readonly string[];
} {
  if (unit.armorSourceError) {
    return { armor: Number.NaN, unresolved: [unit.armorSourceError] };
  }
  if (unit.armorType === JAVA_PATCHWORK_ARMOR_CODE) {
    if (unit.patchworkArmorError) {
      return { armor: Number.NaN, unresolved: [unit.patchworkArmorError] };
    }
    const patchwork = computeSupportPatchworkArmorWeight(
      unit.patchworkArmors ?? [],
      unit.totalArmorPoints,
      unit.tonnage,
    );
    return patchwork.ok
      ? { armor: patchwork.allocatedWeight, unresolved: [] }
      : { armor: Number.NaN, unresolved: [patchwork.reason] };
  }
  if (!isValidWeight(unit.totalArmorPoints)) {
    return {
      armor: Number.NaN,
      unresolved: [
        `Invalid support vehicle totalArmorPoints: ${String(unit.totalArmorPoints)}`,
      ],
    };
  }
  // Entity.java:13153-13156 (48fcb2f64) uses the installed material for mass.
  const materialBar = barRatingFromArmorCode(unit.armorType);
  if (materialBar !== undefined) {
    return {
      armor: getSupportVehicleBarArmorWeight(
        unit.totalArmorPoints,
        materialBar,
        unit.armorTechRating ?? 5,
        isSmallSupportVehicle(unit.tonnage),
      ),
      unresolved: [],
    };
  }
  // Entity.java:13160-13162, ArmorType.java:96-102,301-331,669-688,
  // RoundWeight.java:56-68,92-96,119-121 (48fcb2f64): non-BAR uniform armor
  // resolves via ArmorType.forEntity and rounds with RoundWeight.standard.
  const clanArmor = resolveVehicleClanArmor(
    unit.armorTechLevel,
    unit.techBase === TechBase.CLAN,
  );
  const nativeArmorType = decodeNativeArmorType(unit.armorType, clanArmor);
  if (nativeArmorType !== undefined) {
    return {
      armor: computeVehicleArmorWeight(
        unit.totalArmorPoints,
        nativeArmorType,
        unit.tonnage,
      ),
      unresolved: [],
    };
  }
  const pointsPerTon = supportPatchworkPointsPerTon(unit.armorType, clanArmor);
  if (
    pointsPerTon !== undefined &&
    Number.isFinite(pointsPerTon) &&
    pointsPerTon > 0
  ) {
    return {
      armor:
        unit.totalArmorPoints === 0
          ? 0
          : roundSupportComponentWeight(
              unit.totalArmorPoints / pointsPerTon,
              unit.tonnage,
            ),
      unresolved: [],
    };
  }
  return {
    armor: Number.NaN,
    unresolved: [
      `Unsupported support vehicle armor_type: ${String(unit.armorType)}`,
    ],
  };
}

/** Support construction total; unresolved catalog/transport inputs remain explicit.
 * TestEntity.java:1011-1033 + TestSupportVehicle.java:768-775 order the sum;
 * BLKSupportTankFile.java:96-97 loads fuel directly in tons (not fuel points).
 */
export function computeSupportVehicleWeight(
  unit: SupportVehicleWeightInput,
  registryMassOf?: SupportRegistryMass,
): {
  structure: number;
  engine: number;
  armor: number;
  fuel: number;
  armoredComponents: number;
  exact: number;
  /** Native verifier result, retained for reference comparisons. */
  total: number;
  /** Local final charge. Small support vehicles retain their native kg rule. */
  charged: number;
} & ReturnType<typeof computeSupportPayloadWeights> &
  ReturnType<typeof computeSupportTransportWeights> {
  const structure = computeSupportStructureWeight(unit);
  const engine = computeSupportVehicleEngineWeight(
    unit.engineRating,
    decodeBlkVehicleEngine(unit.engineType, false),
    { ...unit, cruiseMP: unit.movement.cruiseMP },
  );
  const { armor, unresolved: armorUnresolved } =
    computeSupportArmorWeight(unit);
  const rawFuel = unit.fuelTonnage ?? 0;
  const fuel = isValidWeight(rawFuel) ? rawFuel : Number.NaN;
  const payload = computeSupportPayloadWeights(
    {
      ...unit,
      equipment: unit.equipment.filter(
        (m) => chassisMultiplier(m.equipmentId) === undefined,
      ),
    },
    engine,
    registryMassOf,
  );
  const transport = computeSupportTransportWeights(
    unit.transporters ?? [],
    unit.techBase === TechBase.CLAN,
  );
  const { weapons, ammo, miscEquipment, heatSinks, powerAmplifiers, misc } =
    payload;
  const { controls, carryingSpace } = transport;
  // TestEntity.java:1011–1032,2065–2067 at 48fcb2f64. Support vehicles
  // inherit zero armored-component mass. Fuel is added before rounding.
  const armoredComponents = 0;
  const exact =
    engine +
    structure +
    controls +
    heatSinks +
    armor +
    misc +
    miscEquipment +
    weapons +
    ammo +
    powerAmplifiers +
    carryingSpace +
    armoredComponents +
    fuel;
  const total = ceilSupportWeight(exact, unit.tonnage);
  return {
    ...payload,
    ...transport,
    unresolved: [
      ...armorUnresolved,
      ...(Number.isNaN(fuel) ? ['invalid fuel tonnage'] : []),
      ...payload.unresolved,
      ...transport.unresolved,
    ],
    structure,
    engine,
    armor,
    fuel,
    armoredComponents,
    exact,
    total,
    charged: isSmallSupportVehicle(unit.tonnage)
      ? total
      : constructionAllocation(exact),
  };
}
