import { ceilSupportWeight } from './supportRounding';
export { ceilSupportWeight } from './supportRounding';
import { decodeBlkVehicleEngine } from '@/services/conversion/blkEngineIdentity';
import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import {
  ISupportVehicle,
  IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';

import { getSupportVehicleBarArmorWeight } from './armor';
import {
  FIXED_WING_SUPPORT_MOTION,
  computeSupportVehicleEngineWeight,
  getSupportVehicleSizeIndex,
  isSmallSupportVehicle,
  type SupportVehicleMotionKind,
} from './engine';
import {
  computeSupportPayloadWeights,
  type SupportPayloadUnitInput,
  type SupportRegistryMass,
} from './supportPayload';
import { computeSupportTransportWeights } from './supportTransport';

// MegaMek 48fcb2f64a1b TestSupportVehicle.java:90-121 & FixedWingSupport.java:337-345.
const NAVAL_BASE = [0.12, 0.15, 0.17];
const RAIL_BASE = [0.15, 0.2, 0.3];
const BASE: Record<SupportVehicleMotionKind, readonly number[]> = {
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
  return ceilSupportWeight(weight, state.tonnage);
}

/** Structural input shared by ground SupportVehicle and FixedWingSupport. */
export type SupportVehicleWeightInput = SupportPayloadUnitInput &
  Pick<
    ISupportVehicle,
    | 'structuralTechRating'
    | 'engineRating'
    | 'engineTechRating'
    | 'armorType'
    | 'totalArmorPoints'
    | 'barRating'
    | 'armorTechRating'
    | 'fuelTonnage'
    | 'transporters'
    | 'techBase'
  > & {
    readonly motionType: SupportVehicleMotionKind;
    readonly movement: { readonly cruiseMP: number };
  };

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
  total: number;
} & ReturnType<typeof computeSupportPayloadWeights> &
  ReturnType<typeof computeSupportTransportWeights> {
  const structure = computeSupportStructureWeight(unit);
  const engine = computeSupportVehicleEngineWeight(
    unit.engineRating,
    decodeBlkVehicleEngine(unit.engineType, false),
    { ...unit, cruiseMP: unit.movement.cruiseMP },
  );
  const standard = getArmorDefinition(ArmorTypeEnum.STANDARD);
  if (!standard) throw new Error('Missing standard armor definition');
  const armor =
    unit.armorType >= 43 && unit.armorType <= 51
      ? getSupportVehicleBarArmorWeight(
          unit.totalArmorPoints,
          unit.barRating,
          unit.armorTechRating,
          isSmallSupportVehicle(unit.tonnage),
        )
      : ceilSupportWeight(
          unit.totalArmorPoints / standard.pointsPerTon,
          unit.tonnage,
        );
  const fuel = unit.fuelTonnage ?? 0;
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
  return {
    ...payload,
    ...transport,
    unresolved: [...payload.unresolved, ...transport.unresolved],
    structure,
    engine,
    armor,
    fuel,
    armoredComponents,
    exact,
    total: ceilSupportWeight(exact, unit.tonnage),
  };
}
