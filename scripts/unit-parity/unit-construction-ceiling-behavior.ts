/**
 * Grounded, independent behavioral probes for the remaining `getWeightCeiling*`
 * verifier settings across their pinned MegaMek consumer cells:
 * - `vehicles/TestTank`            `getWeightCeilingStructure` (provable)
 * - `aerospace/TestAero`           `getWeightCeilingArmor`     (provable, patchwork)
 * - `battlemechs/TestMek`          `getWeightCeilingPowerAmp`  (provable)
 * - `aerospace/TestSupportVehicle` `getWeightCeilingArmor`     (provable, patchwork)
 * - `vehicles/TestSupportVehicle`  `getWeightCeilingArmor`     (provable, patchwork)
 * - `battlemechs/TestMek`          `getWeightCeilingGyro`      (mathematical blocker)
 *
 * Uses type-only imports from `unit-construction-settings` to avoid any
 * circular runtime dependency when wired into `defaultLocalSetting`.
 */
import type { IMountedEquipmentInstance } from '../../packages/engine/src/types/equipment/MountedEquipment';
import type { computeFixedWingSupportWeight } from '../../packages/engine/src/utils/construction/aerospace/fixedWingSupportWeight';
import type { calculateGyroWeight } from '../../packages/engine/src/utils/construction/gyroCalculations';
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import { CockpitType } from '../../packages/engine/src/types/construction/CockpitType';
import { MechLocation } from '../../packages/engine/src/types/construction/CriticalSlotAllocation';
import { EngineType } from '../../packages/engine/src/types/construction/EngineType';
import { GyroType } from '../../packages/engine/src/types/construction/GyroType';
import { HeatSinkType } from '../../packages/engine/src/types/construction/HeatSinkType';
import { InternalStructureType } from '../../packages/engine/src/types/construction/InternalStructureType';
import { TechBase } from '../../packages/engine/src/types/enums/TechBase';
import { EquipmentCategory } from '../../packages/engine/src/types/equipment/EquipmentCategory';
import { GroundMotionType } from '../../packages/engine/src/types/unit/BaseUnitInterfaces';
import { MechConfiguration } from '../../packages/engine/src/types/unit/BattleMechInterfaces';
import { resolveAerospaceSourceArmor } from '../../packages/engine/src/utils/construction/aerospace/sourceArmor';
import { getEditorMechWeight } from '../../packages/engine/src/utils/construction/editorMechWeight';
import {
  computeVehicleStructureWeight,
  VehicleStructureType,
} from '../../packages/engine/src/utils/construction/vehicle/structure';
import {
  probeMekGyroCeiling,
  probeSupportVehiclePatchworkArmorCeiling,
} from './unit-construction-ceiling-blockers';
import {
  CEIL_TOLERANCE,
  CEILING_RULE_PINS,
  matchingJavaCeils,
  runDiscriminatingCeilingProbe,
  type ICeilingCellProbeResult,
  type ObserveCeilingFn,
} from './unit-construction-ceiling-core';

export {
  probeMekGyroCeiling,
  probeSupportVehiclePatchworkArmorCeiling,
} from './unit-construction-ceiling-blockers';
export {
  applyJavaCeil,
  CEILING_GOAL_PINS,
  CEILING_RULE_PINS,
  classifyJavaCeil,
  HANDLED_CEILING_CELLS,
  isDistinguishingRawInput,
  JAVA_CEIL_INCREMENTS,
  matchingJavaCeils,
  probeCeilingCandidateMatrix,
  type CeilingProbeStatus,
  type ICeilingCellProbeResult,
  type ICeilingRulePin,
  type ICeilingStimulusObservation,
  type IHandledCeilingCell,
  type JavaCeilIncrement,
  type ObserveCeilingFn,
} from './unit-construction-ceiling-core';

export interface ICeilingCalculatorOverrides {
  readonly computeVehicleStructureWeight?: typeof computeVehicleStructureWeight;
  readonly resolveAerospaceSourceArmor?: typeof resolveAerospaceSourceArmor;
  readonly getEditorMechWeight?: typeof getEditorMechWeight;
  readonly calculateGyroWeight?: typeof calculateGyroWeight;
  readonly computeFixedWingSupportWeight?: typeof computeFixedWingSupportWeight;
  readonly parseSupportTankPatchworkArmor?: (blkText: string) => number | null;
}

export interface ICeilingBehaviorProbeOptions {
  /** Optional `observeCeiling` from `unit-construction-settings.ts` (cycle-free injection). */
  readonly observeCeiling?: ObserveCeilingFn;
  /** Optional overrides strictly for unit-testing candidate discrimination and fail-closed paths. */
  readonly overrides?: ICeilingCalculatorOverrides;
}

// --- 1. vehicles/TestTank :: getWeightCeilingStructure -----------------------

const TANK_STRUCTURE_OWNER =
  'packages/engine/src/utils/construction/vehicle/structure.ts:194-213 computeVehicleStructureWeight (wired via packages/engine/src/utils/construction/vehicle/weightComposition.ts:121-125)';

/** Probe `vehicles/TestTank` `getWeightCeilingStructure` across Tank & VTOL. */
export function probeTankStructureCeiling(
  options: ICeilingBehaviorProbeOptions = {},
): ICeilingCellProbeResult {
  const calc =
    options.overrides?.computeVehicleStructureWeight ??
    computeVehicleStructureWeight;
  return runDiscriminatingCeilingProbe({
    key: 'getWeightCeilingStructure',
    family: 'vehicles',
    verifierClass: 'TestTank',
    owner: TANK_STRUCTURE_OWNER,
    javaPin: CEILING_RULE_PINS['TestTank:getWeightCeilingStructure'],
    observeCeiling: options.observeCeiling,
    discriminating: [
      {
        label:
          'Tank Tracked Endo-Steel 23 t (raw 1.15 t, separates all 5 Ceil steps)',
        raw: 23 * 0.1 * 0.5,
        evaluate: () => ({
          ok: true,
          weight: calc(
            23,
            VehicleStructureType.ENDO_STEEL,
            GroundMotionType.TRACKED,
          ),
        }),
      },
      {
        label:
          'Tank Tracked Standard 21 t (raw 2.1 t, separates TON/HALF_TON/QUARTER_TON/TENTH_TON)',
        raw: 21 * 0.1,
        evaluate: () => ({
          ok: true,
          weight: calc(
            21,
            VehicleStructureType.STANDARD,
            GroundMotionType.TRACKED,
          ),
        }),
      },
      {
        label:
          'VTOL Endo-Steel 23 t (raw 1.15 t, subtype parity across TestTank)',
        raw: 23 * 0.1 * 0.5,
        evaluate: () => ({
          ok: true,
          weight: calc(
            23,
            VehicleStructureType.ENDO_STEEL,
            GroundMotionType.VTOL,
          ),
        }),
      },
    ],
    boundaries: [
      {
        label: 'Exact half-ton boundary: Tank Standard 25 t (raw 2.5 t)',
        raw: 2.5,
        evaluate: () => ({
          ok: true,
          weight: calc(
            25,
            VehicleStructureType.STANDARD,
            GroundMotionType.TRACKED,
          ),
        }),
      },
      {
        label: 'Exact whole-ton boundary: Tank Standard 30 t (raw 3.0 t)',
        raw: 3.0,
        evaluate: () => ({
          ok: true,
          weight: calc(
            30,
            VehicleStructureType.STANDARD,
            GroundMotionType.TRACKED,
          ),
        }),
      },
    ],
  });
}

// --- 2. aerospace/TestAero :: getWeightCeilingArmor (patchwork) --------------

const AERO_PATCHWORK_OWNER =
  'packages/engine/src/utils/construction/aerospace/sourceArmor.ts:162-202,245-252 resolveAerospaceSourceArmor -> packages/engine/src/utils/construction/aerospace/armor.ts:270-284 aerospacePatchworkArmorWeight';

function makePatchworkAsfSource(
  armor: readonly [number, number, number, number],
  arcCodes: readonly [number, number, number, number],
) {
  return {
    unitType: 'AeroSpaceFighter',
    tonnage: 50,
    type: 'IS Level 2',
    armorType: 7,
    armor: [...armor],
    rawTags: {
      Nose_armor_type: String(arcCodes[0]),
      'Right Wing_armor_type': String(arcCodes[1]),
      'Left Wing_armor_type': String(arcCodes[2]),
      Aft_armor_type: String(arcCodes[3]),
      Nose_armor_tech: 'Inner Sphere',
      'Right Wing_armor_tech': 'Inner Sphere',
      'Left Wing_armor_tech': 'Inner Sphere',
      Aft_armor_tech: 'Inner Sphere',
    },
  };
}

function evalPatchworkAsf(
  resolver: typeof resolveAerospaceSourceArmor,
  armor: readonly [number, number, number, number],
  arcCodes: readonly [number, number, number, number],
):
  | { readonly ok: true; readonly weight: number; readonly note: string }
  | { readonly ok: false; readonly reason: string } {
  const res = resolver(makePatchworkAsfSource(armor, arcCodes));
  if (!res.supported)
    return { ok: false, reason: `unsupported: ${res.reason}` };
  if (!res.isPatchwork || res.termKey !== 'getWeightAllocatedArmor') {
    return {
      ok: false,
      reason: `unexpected termKey=${res.termKey}, isPatchwork=${String(res.isPatchwork)}`,
    };
  }
  return { ok: true, weight: res.weight, note: `termKey=${res.termKey}` };
}

/** Probe `aerospace/TestAero` `getWeightCeilingArmor` via patchwork ASF armor. */
export function probeAeroPatchworkArmorCeiling(
  options: ICeilingBehaviorProbeOptions = {},
): ICeilingCellProbeResult {
  const resolver =
    options.overrides?.resolveAerospaceSourceArmor ??
    resolveAerospaceSourceArmor;
  return runDiscriminatingCeilingProbe({
    key: 'getWeightCeilingArmor',
    family: 'aerospace',
    verifierClass: 'TestAero',
    owner: AERO_PATCHWORK_OWNER,
    javaPin: CEILING_RULE_PINS['TestAero:getWeightCeilingArmor'],
    observeCeiling: options.observeCeiling,
    discriminating: [
      {
        label:
          'Patchwork ASF sub-half-ton: [1 Std, 1 IS FF-Al, 1 Std, 0 Std] (raw 0.18080357... t)',
        raw: 2 / 16 + 1 / (16 * 1.12),
        evaluate: () => evalPatchworkAsf(resolver, [1, 1, 1, 0], [0, 19, 0, 0]),
      },
      {
        label:
          'Patchwork ASF above-1t: [17 Std, 1 IS FF-Al, 1 Std, 0 Std] (raw 1.18080357... t)',
        raw: 18 / 16 + 1 / (16 * 1.12),
        evaluate: () =>
          evalPatchworkAsf(resolver, [17, 1, 1, 0], [0, 19, 0, 0]),
      },
    ],
    boundaries: [
      {
        label:
          'Sum-before-ceil & exact-boundary control: [4 Std, 4 Std, 0, 0] (raw 0.5 t)',
        raw: 8 / 16,
        evaluate: () => evalPatchworkAsf(resolver, [4, 4, 0, 0], [0, 0, 0, 0]),
      },
    ],
    extraControls: () => {
      const stdRes = evalPatchworkAsf(resolver, [0, 16, 0, 0], [0, 0, 0, 0]);
      const hardRes = evalPatchworkAsf(resolver, [0, 16, 0, 0], [0, 4, 0, 0]);
      const ok =
        stdRes.ok &&
        hardRes.ok &&
        Math.abs(stdRes.weight - 1.0) < CEIL_TOLERANCE &&
        Math.abs(hardRes.weight - 2.0) < CEIL_TOLERANCE;
      return {
        failureReason: ok
          ? null
          : `Per-arc sensitivity control failed: Standard(16)=${stdRes.ok ? stdRes.weight : stdRes.reason}, Hardened(16)=${hardRes.ok ? hardRes.weight : hardRes.reason}`,
        stimuli: [
          {
            label:
              'Per-arc patchwork sensitivity: RW 16 pts Standard (1.0 t) vs Hardened (2.0 t)',
            kind: 'sensitivity-control',
            raw: 2.0,
            observed: hardRes.ok ? hardRes.weight : null,
            matchingSteps: hardRes.ok
              ? matchingJavaCeils(2.0, hardRes.weight)
              : [],
            distinguishesAllFive: false,
            passed: ok,
            detail: `Standard=${stdRes.ok ? stdRes.weight : 'err'} t; Hardened=${hardRes.ok ? hardRes.weight : 'err'} t`,
          },
        ],
      };
    },
  });
}

// --- 3. battlemechs/TestMek :: getWeightCeilingPowerAmp ----------------------

const MEK_POWER_AMP_OWNER =
  'packages/engine/src/utils/construction/editorMechWeight.ts:81-95 getEditorMechWeight -> packages/engine/src/utils/construction/retainedSystemWeight.ts:29-52,139-155 getRetainedSystemWeightBreakdown -> packages/engine/src/utils/construction/vehicle/powerAmplifier.ts:47-53 computePowerAmplifierWeight';

function makeEnergyMount(
  instanceId: string,
  equipmentId: string,
  name: string,
  weight: number,
  criticalSlots: number,
  heat: number,
  slot: number,
): IMountedEquipmentInstance {
  return {
    instanceId,
    equipmentId,
    name,
    category: EquipmentCategory.ENERGY_WEAPON,
    weight,
    criticalSlots,
    heat,
    techBase: TechBase.INNER_SPHERE,
    location: MechLocation.LEFT_TORSO,
    slots: Array.from({ length: criticalSlots }, (_, idx) => slot + idx),
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
}

function evalMechPowerAmp(
  calc: typeof getEditorMechWeight,
  engineType: EngineType,
  equipment: readonly IMountedEquipmentInstance[],
): number {
  return calc(
    50,
    {
      engineType,
      engineRating: 200,
      gyroType: GyroType.STANDARD,
      cockpitType: CockpitType.STANDARD,
      internalStructureType: InternalStructureType.STANDARD,
      heatSinkType: HeatSinkType.SINGLE,
      heatSinkCount: 10,
      jumpMP: 0,
      techBase: TechBase.INNER_SPHERE,
      equipment: [...equipment],
    },
    0,
    MechConfiguration.BIPED,
  ).weights.retainedEquipmentWeight;
}

/** Probe `battlemechs/TestMek` `getWeightCeilingPowerAmp` via BattleMech weight pipeline. */
export function probeMekPowerAmpCeiling(
  options: ICeilingBehaviorProbeOptions = {},
): ICeilingCellProbeResult {
  const calc = options.overrides?.getEditorMechWeight ?? getEditorMechWeight;
  const med = makeEnergyMount(
    'pa-ml',
    'medium-laser',
    'Medium Laser',
    1,
    1,
    3,
    0,
  );
  const sml = makeEnergyMount(
    'pa-sl',
    'small-laser',
    'Small Laser',
    0.5,
    1,
    1,
    1,
  );
  const lrgA = makeEnergyMount(
    'pa-l1',
    'large-laser',
    'Large Laser',
    5,
    2,
    8,
    2,
  );
  const lrgB = makeEnergyMount(
    'pa-l2',
    'large-laser',
    'Large Laser',
    5,
    2,
    8,
    4,
  );
  const fullLoad = [lrgA, lrgB, med, sml];

  return runDiscriminatingCeilingProbe({
    key: 'getWeightCeilingPowerAmp',
    family: 'battlemechs',
    verifierClass: 'TestMek',
    owner: MEK_POWER_AMP_OWNER,
    javaPin: CEILING_RULE_PINS['TestMek:getWeightCeilingPowerAmp'],
    observeCeiling: options.observeCeiling,
    discriminating: [
      {
        label:
          'ICE Mek + 1.5 t energy weapons (raw 0.15 t, separates all 5 Ceil steps)',
        raw: 1.5 / 10,
        evaluate: () => ({
          ok: true,
          weight: evalMechPowerAmp(calc, EngineType.ICE, [med, sml]),
          note: 'engine=ICE',
        }),
      },
      {
        label:
          'Fuel Cell Mek + 11.5 t energy weapons (raw 1.15 t, separates all 5 Ceil steps)',
        raw: 11.5 / 10,
        evaluate: () => ({
          ok: true,
          weight: evalMechPowerAmp(calc, EngineType.FUEL_CELL, fullLoad),
          note: 'engine=FUEL_CELL',
        }),
      },
    ],
    boundaries: [
      {
        label:
          'Exact half-ton boundary: ICE Mek + 5.0 t Large Laser (raw 0.5 t)',
        raw: 0.5,
        evaluate: () => ({
          ok: true,
          weight: evalMechPowerAmp(calc, EngineType.ICE, [lrgA]),
        }),
      },
      {
        label:
          'Exact whole-ton boundary: ICE Mek + 10.0 t 2x Large Laser (raw 1.0 t)',
        raw: 1.0,
        evaluate: () => ({
          ok: true,
          weight: evalMechPowerAmp(calc, EngineType.ICE, [lrgA, lrgB]),
        }),
      },
    ],
    extraControls: () => {
      const fusionWeight = evalMechPowerAmp(
        calc,
        EngineType.STANDARD,
        fullLoad,
      );
      const ok = Math.abs(fusionWeight) < CEIL_TOLERANCE;
      return {
        failureReason: ok
          ? null
          : `Fusion negative control leaked retainedEquipmentWeight=${fusionWeight} t (expected 0 t)`,
        stimuli: [
          {
            label:
              'Negative control: Standard Fusion Mek + 11.5 t energy weapons -> 0 t',
            kind: 'negative-control',
            raw: 0,
            observed: fusionWeight,
            matchingSteps: [],
            distinguishesAllFive: false,
            passed: ok,
            detail: `retainedEquipmentWeight=${fusionWeight} t; expected=0 t`,
          },
        ],
      };
    },
  });
}

// --- Dispatch & LocalSetting adapter -----------------------------------------

/** Probe one of the 6 remaining `getWeightCeiling*` gap cells, or `undefined`. */
export function probeCeilingCell(
  key: string,
  family: string,
  verifierClass: string,
  options: ICeilingBehaviorProbeOptions = {},
): ICeilingCellProbeResult | undefined {
  if (
    key === 'getWeightCeilingStructure' &&
    family === 'vehicles' &&
    verifierClass === 'TestTank'
  ) {
    return probeTankStructureCeiling(options);
  }
  if (
    key === 'getWeightCeilingArmor' &&
    family === 'aerospace' &&
    verifierClass === 'TestAero'
  ) {
    return probeAeroPatchworkArmorCeiling(options);
  }
  if (
    key === 'getWeightCeilingPowerAmp' &&
    family === 'battlemechs' &&
    verifierClass === 'TestMek'
  ) {
    return probeMekPowerAmpCeiling(options);
  }
  if (
    key === 'getWeightCeilingArmor' &&
    (family === 'aerospace' || family === 'vehicles') &&
    verifierClass === 'TestSupportVehicle'
  ) {
    return probeSupportVehiclePatchworkArmorCeiling(family, options);
  }
  if (
    key === 'getWeightCeilingGyro' &&
    family === 'battlemechs' &&
    verifierClass === 'TestMek'
  ) {
    return probeMekGyroCeiling(options);
  }
  return undefined;
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for the 6 remaining `getWeightCeiling*` gap
 * combinations, and `undefined` for every unhandled combination.
 */
export function ceilingBehaviorLocalSetting(
  key: string,
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: ICeilingBehaviorProbeOptions = {},
): LocalSetting | undefined {
  const result = probeCeilingCell(key, ctx.family, ctx.verifierClass, options);
  if (!result) return undefined;
  if (result.status === 'observed' && result.value !== null && result.owner) {
    return { value: result.value, owner: result.owner };
  }
  return {
    gap: `${result.status}: ${result.reason ?? `unable to observe ${key} for ${ctx.family}/${ctx.verifierClass}`}`,
  };
}
