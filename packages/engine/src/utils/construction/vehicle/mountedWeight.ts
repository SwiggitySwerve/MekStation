/** Resolve mounted mass once; compose only quantities whose inputs are known. */
import type { IEquipmentItem } from '@/types/equipment';
import type {
  IVehicleMountedEquipment,
  ITurretConfiguration,
  IVehicleAllowanceSourceContext,
} from '@/types/unit/VehicleInterfaces';

import { formulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import { VARIABLE_EQUIPMENT_FORMULAS } from '@/services/equipment/variableEquipmentFormulas';
import { VehicleLocation } from '@/types/construction';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { entryAt, itemAt } from '@/utils/indexed';
import { atTonnageBoundary } from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { VehicleControlsLiftContext } from './controlsLift';

import {
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import { countsTowardTargetingComputer } from '../targetingComputerMass';
import {
  computeVehicleInstalledEngineWeight,
  isSmallSupportVehicle,
  type VehicleInstalledEngineState,
} from './engine';
import {
  getVehicleSourceIdentity,
  isClanCaseSourceId,
} from './equipmentMounts';
import {
  computeTestTankMountedTerms,
  sumMountedWeights,
  type TestTankMountedEquipmentTerms,
} from './mountedEquipmentTerms';
export type { TestTankMountedEquipmentTerms } from './mountedEquipmentTerms';
import { isPowerAmplifierEnergyWeapon } from './powerAmplifier';
import { smallSupportClipWeight } from './smallSupportWeapons';
import {
  applyVehicleMountMechanismWeights,
  computeTurretWeight,
  getVehicleTurretMechanismFigures,
  isSponsonMechanismPayload,
  isVehicleMechanismMountId,
  turretRoundsToKilogram,
} from './turret';
import {
  applyVehicleDumperWeights,
  isFireControlBasisWeapon,
  isVehicleDumperId,
  resolveVehicleAccessoryMass,
  resolveVehicleVariableMass,
} from './variableEquipmentMass';
import {
  isInsulatorLinkableLaser,
  sumVehicleHeatLoad,
} from './vehicleHeatLoad';

/** `isAmmo`: the mount is a bin; ammo and launcher records can share an id. */
export type EquipmentResolver = (
  equipmentId: string,
  isAmmo?: boolean,
) => IEquipmentItem | undefined;

/** Raw heat-neutral weapon load: MegaMek 48fcb2f64a1b TestEntity.java:945-950.
 * Unlike BV heat, ammunition-fed flamers/chemical lasers contribute zero;
 * plasma weapons still contribute. Non-weapon plasma-named items do not.
 */
export function getVehicleHeatNeutralWeaponHeat(
  item: Pick<IEquipmentItem, 'category' | 'name' | 'heat' | 'special'>,
): number | null {
  const weapon = isFireWeaponCategory(item.category);
  // TestEntity.java:945-950 selects laser/PPC/plasma/flamer flags, not the
  // catalog's broader Energy category. Heavy/vehicle flamers use ammunition.
  const excludedEnergy = /tsemp|taser/i.test(item.name);
  return (isPowerAmplifierEnergyWeapon(item) && !excludedEnergy) ||
    (weapon && /plasma/i.test(item.name))
    ? item.heat !== undefined && isValidWeight(item.heat)
      ? item.heat
      : null
    : 0;
}

export interface VehicleMountedWeightState
  extends
    IVehicleAllowanceSourceContext,
    Pick<VehicleControlsLiftContext, 'unitType'>,
    Partial<Omit<VehicleInstalledEngineState, 'unitType'>> {
  equipment: readonly IVehicleMountedEquipment[];
  turret: ITurretConfiguration | null;
  secondaryTurret: ITurretConfiguration | null;
  year?: number;
  engineWeight?: number;
}

/** One owner for Basic/Advanced Fire Control catalog identities. */
function isFireControlMountId(id: string): boolean {
  return id === 'basic-fire-control' || id === 'advanced-fire-control';
}

export interface SupportFireControlAllowanceContext {
  readonly isSupportVehicle: boolean;
  readonly isOmni?: boolean;
  /** Whether Basic or Advanced Fire Control is mounted; null while unresolved. */
  readonly hasFireControl?: boolean | null;
  /** Total mounted weapon tonnage (`supportVee.getWeaponList()`); null while unresolved. */
  readonly weaponWeight?: number | null;
  /** Omni support base-chassis fire-control weight (tons); omitted defaults to 0.0 (Entity.java:344). */
  readonly baseChassisFireConWeight?: number;
  /** Precomputed overload state from mountedWeight when raw facts are not re-supplied. */
  readonly precomputedOverloaded?: boolean | null;
}

export interface SupportFireControlAllowanceResult {
  readonly overloaded: boolean | null;
  readonly issues: readonly string[];
}

/**
 * Derive fire-control presence and total mounted weapon weight (`getWeaponList()`)
 * from resolved mounts (`TestSupportVehicle.java:1144-1161`, MegaMek `48fcb2f64a1b`).
 */
export function getSupportFireControlFactsFromMounts(
  mounts: readonly Pick<
    VehicleMountFigure,
    'id' | 'item' | 'weapon' | 'isAmmunition' | 'weight'
  >[],
): { hasFireControl: boolean | null; weaponWeight: number | null } {
  const hasUnresolvedNonAmmo = mounts.some(
    (m) => m.item === undefined && !m.isAmmunition,
  );
  const resolvedHasFireControl = mounts.some(
    (m) => m.item !== undefined && isFireControlMountId(m.id),
  );
  const hasFireControl = resolvedHasFireControl
    ? true
    : hasUnresolvedNonAmmo
      ? null
      : false;
  if (hasUnresolvedNonAmmo) {
    return { hasFireControl, weaponWeight: null };
  }
  let weaponWeight = 0;
  for (const mount of mounts) {
    if (!mount.weapon) continue;
    if (mount.weight === null || !isValidWeight(mount.weight)) {
      return { hasFireControl, weaponWeight: null };
    }
    weaponWeight += mount.weight;
  }
  return {
    hasFireControl,
    weaponWeight: Number.isFinite(weaponWeight) ? weaponWeight : null,
  };
}

/**
 * One owner for Omni support-vehicle base-chassis fire-control capacity
 * (`TestSupportVehicle.java:1144-1161` at MegaMek `48fcb2f64a1b`; `Entity.java:344`
 * default `0.0`). Checks `weaponWeight / 10.0 > baseChassisFireConWeight` without
 * hundredths truncation so small-SV kilogram/sub-kilogram limits remain exact,
 * while `atTonnageBoundary` prevents IEEE-754 sum noise from false overloads.
 */
export function evaluateSupportFireControlAllowance(
  context: SupportFireControlAllowanceContext,
): SupportFireControlAllowanceResult {
  if (!context.isSupportVehicle) {
    return { overloaded: false, issues: [] };
  }
  if (
    context.baseChassisFireConWeight !== undefined &&
    !isValidWeight(context.baseChassisFireConWeight)
  ) {
    return {
      overloaded: null,
      issues: ['Base chassis fire control mass is invalid'],
    };
  }
  if (!context.isOmni || context.hasFireControl === false) {
    return { overloaded: false, issues: [] };
  }
  if (
    context.hasFireControl === undefined &&
    context.weaponWeight === undefined
  ) {
    return {
      overloaded:
        context.precomputedOverloaded === undefined
          ? false
          : context.precomputedOverloaded,
      issues: [],
    };
  }
  if (
    context.hasFireControl === null ||
    context.hasFireControl === undefined ||
    context.weaponWeight === null ||
    context.weaponWeight === undefined
  ) {
    return { overloaded: null, issues: [] };
  }
  if (!isValidWeight(context.weaponWeight)) {
    return {
      overloaded: null,
      issues: ['Fire control weapon mass is invalid'],
    };
  }
  const required = context.weaponWeight / 10;
  const allowed = context.baseChassisFireConWeight ?? 0;
  return {
    overloaded: required > allowed && !atTonnageBoundary(required, allowed),
    issues: [],
  };
}

/** One mount as this owner resolved and weighed it (final mass, after variable rules). */
export interface VehicleMountFigure {
  readonly instanceId: string;
  /** Resolved catalog id, or the stored id when the definition is unresolved. */
  readonly id: string;
  /** The source id (keeps any `:size:` suffix), or the stored id. */
  readonly sourceId: string;
  readonly item: IEquipmentItem | undefined;
  readonly weapon: boolean;
  readonly isAmmunition: boolean;
  readonly weight: number | null;
  readonly location: string;
  readonly pintleMounted: boolean;
}

export interface VehicleMountedWeightBreakdown extends Partial<TestTankMountedEquipmentTerms> {
  equipment: number | null;
  /** Non-ammunition mechanism basis; armor-type mount facts remain unrepresented. */
  turretEquipment: number | null;
  secondaryTurretEquipment: number | null;
  /** Actual primary mounted mass, including ammunition. */
  turretMounted: number | null;
  secondaryTurretMounted: number | null;
  /** Basis from the existing amplifier equipment classification owner. */
  energyWeapons: number | null;
  turret: number | null;
  secondaryTurret: number | null;
  primaryAllowanceOverloaded: boolean | null;
  secondaryAllowanceOverloaded: boolean | null;
  /** Omni support vehicles only (`TestSupportVehicle.java:1155-1161`). */
  fireControlAllowanceOverloaded?: boolean | null;
  unresolvedMountIds: readonly string[];
  issues: readonly string[];
}

/** MegaMek 48fcb2f6 has IS CASE 0.5 t (MiscType.java:4709-4715) and Clan CASE
 * 0 t (:4774-4780). The catalog carries the IS item, which `clcase` resolves to;
 * like aerospace sourceWeight.ts, the Clan source weighs 0 under that identity.
 */
function isClanCaseMount(
  mount: IVehicleMountedEquipment,
  item: IEquipmentItem | undefined,
): boolean {
  return (
    item?.id === 'case' &&
    isClanCaseSourceId(mount.sourceIdentity?.sourceId ?? '')
  );
}

export function computeVehicleMountedWeightFigures(
  state: VehicleMountedWeightState,
  resolve: EquipmentResolver,
): VehicleMountedWeightBreakdown & {
  rawWeaponHeat: number | null;
  primarySummary: ReturnType<typeof getVehicleTurretMechanismFigures>;
  secondarySummary: ReturnType<typeof getVehicleTurretMechanismFigures>;
  mounts: readonly VehicleMountFigure[];
} {
  const unresolvedMountIds: string[] = [];
  const issues: string[] = [];
  const engineWeight =
    state.engineWeight ??
    (state.tonnage !== undefined &&
    state.motionType !== undefined &&
    state.engineRating !== undefined &&
    state.engineType !== undefined &&
    state.cruiseMP !== undefined
      ? computeVehicleInstalledEngineWeight({
          tonnage: state.tonnage,
          motionType: state.motionType,
          engineRating: state.engineRating,
          engineType: state.engineType,
          cruiseMP: state.cruiseMP,
          engineTechRating: state.engineTechRating,
          unitType: state.unitType,
        })
      : undefined);
  const mounted = state.equipment.map((mount, order) => {
    const item = resolve(mount.equipmentId, mount.isAmmo === true);
    const equipmentId = item?.id ?? mount.equipmentId;
    const isAmmunition =
      mount.isAmmo === true ||
      item?.category === EquipmentCategory.AMMUNITION ||
      isNativeMegaMekMiscAmmoId(equipmentId);
    const weapon =
      item !== undefined && !isAmmunition && isNativeMegaMekWeaponMount(item);
    const clanCase = isClanCaseMount(mount, item);
    const accessoryMass =
      item &&
      resolveVehicleAccessoryMass(
        item,
        state.tonnage === undefined
          ? undefined
          : {
              tonnage: state.tonnage,
              engineWeight,
              isSupportVehicle: state.unitType === UnitType.SUPPORT_VEHICLE,
            },
      );
    const mass = clanCase
      ? 0
      : accessoryMass === undefined
        ? item?.weight
        : accessoryMass;
    const weight =
      mass !== null && mass !== undefined && isValidWeight(mass) ? mass : null;
    if (weight === null) {
      unresolvedMountIds.push(mount.id);
      issues.push(`Mount ${mount.id}: unresolved or invalid equipment mass`);
    }
    return {
      item,
      clanCase,
      instanceId: mount.id,
      sourceId: getVehicleSourceIdentity(mount)?.sourceId ?? mount.equipmentId,
      weapon,
      id: equipmentId,
      location: mount.location,
      order,
      laser: isInsulatorLinkableLaser(item),
      linked: false,
      insulated: false,
      capacitor: false,
      weight,
      computerFormula:
        item && /targeting[- ]?computer/i.test(equipmentId)
          ? (item.variableEquipmentId ??
            (item.techBase === TechBase.CLAN
              ? 'targeting-computer-clan'
              : 'targeting-computer-is'))
          : undefined,
      computerRelevant:
        item === undefined ||
        countsTowardTargetingComputer(equipmentId, item.category),
      heat: item === undefined ? null : getVehicleHeatNeutralWeaponHeat(item),
      // Native MiscType includes electronics (Nova CEWS), but never weapons/ammo.
      miscHeatExcluded: item === undefined || isAmmunition || weapon,
      isAmmunition,
      sponsonPayload: isSponsonMechanismPayload({
        isSponsonMounted: mount.isSponsonMounted,
        isAmmunition,
        id: item?.id ?? mount.equipmentId,
      }),
      pintleMounted: mount.isPintleTurretMounted === true,
      // An unresolved definition has unknown classification as well as mass.
      needsAmplifier: item === undefined || isPowerAmplifierEnergyWeapon(item),
      inSecondaryTurret: mount.location === VehicleLocation.TURRET_2,
      inPrimaryTurret:
        mount.isTurretMounted && mount.location !== VehicleLocation.TURRET_2,
    };
  });
  const sum = (group: typeof mounted, label: string): number | null =>
    sumMountedWeights(group, label, issues);
  const isSupport = state.unitType === UnitType.SUPPORT_VEHICLE;
  // MiscType.java:707-711 (48fcb2f64a1b): baseChassisFireConWeight applies to
  // support vehicles only; reuse the single allowance owner for invalid-input fail-closed.
  const baseChassisFireConIssues = evaluateSupportFireControlAllowance({
    isSupportVehicle: isSupport,
    baseChassisFireConWeight: state.baseChassisFireConWeight,
  }).issues;
  const invalidBaseChassisFireConWeight = baseChassisFireConIssues.length > 0;
  if (invalidBaseChassisFireConWeight) {
    issues.push(...baseChassisFireConIssues);
  }
  const baseChassisFireConWeight =
    isSupport && !invalidBaseChassisFireConWeight
      ? state.baseChassisFireConWeight
      : undefined;
  const hasUnresolvedFireControlBasisMount = mounted.some(
    (m) =>
      m.item === undefined && itemAt(state.equipment, m.order).isAmmo !== true,
  );
  // MiscType.java:714-722: AMS and non-support infantry weapons are not basis.
  const weaponWeight = hasUnresolvedFireControlBasisMount
    ? null
    : sum(
        mounted.filter(
          (m) =>
            m.item !== undefined &&
            m.weapon &&
            isFireControlBasisWeapon(m.item),
        ),
        'Fire control basis',
      );
  const hasPositiveTonnage =
    state.tonnage !== undefined &&
    Number.isFinite(state.tonnage) &&
    state.tonnage > 0;
  for (const mount of mounted) {
    if (!mount.item || mount.clanCase) continue;
    const isFireControl = isFireControlMountId(mount.item.id);
    if (isFireControl) {
      if (invalidBaseChassisFireConWeight) {
        mount.weight = null;
        unresolvedMountIds.push(mount.instanceId);
        continue;
      }
      if ((baseChassisFireConWeight ?? 0) === 0) {
        if (!hasPositiveTonnage || weaponWeight === null) {
          mount.weight = null;
          unresolvedMountIds.push(mount.instanceId);
          issues.push(
            !hasPositiveTonnage
              ? `Mount ${mount.instanceId}: missing tonnage for fire control mass`
              : `Mount ${mount.instanceId}: unresolved fire control weapon basis`,
          );
          continue;
        }
      }
    } else if (state.tonnage === undefined) {
      continue;
    }
    const weight = resolveVehicleVariableMass(mount.item, mount.sourceId, {
      tonnage: state.tonnage ?? 0,
      engineWeight,
      weaponWeight: weaponWeight ?? undefined,
      baseChassisFireConWeight,
      isSupportVehicle: isSupport,
    });
    // Keep the existing unsupported-rule policy; the complete handler total
    // remains reserved. Newly computed invalid mass is explicitly unavailable.
    if (weight !== undefined) {
      mount.weight = isValidWeight(weight) ? weight : null;
      if (mount.weight === null) {
        unresolvedMountIds.push(mount.instanceId);
        issues.push(
          `Mount ${mount.instanceId}: invalid variable equipment mass`,
        );
      }
    }
  }
  // MiscType.java:614-616: reuse the formula owner after variable weapon mass;
  // TestTank.java:178-226 derives turret mechanism mass from mounted tonnage.
  if (mounted.some((m) => m.computerFormula)) {
    const directFireWeaponTonnage = sum(
      mounted.filter((m) => m.computerRelevant),
      'Targeting computer basis',
    );
    for (const mount of mounted)
      if (mount.computerFormula)
        mount.weight =
          directFireWeaponTonnage === null
            ? null
            : formulaEvaluator.evaluate(
                entryAt(VARIABLE_EQUIPMENT_FORMULAS, mount.computerFormula)
                  .weight,
                { directFireWeaponTonnage },
              );
  }
  // Mounted.java:729-738: dumpers weigh from their linked cargo, one owner for
  // the editor and the support handler.
  if (state.tonnage !== undefined)
    applyVehicleDumperWeights(mounted, {
      tonnage: state.tonnage,
      isSupportVehicle: state.unitType === UnitType.SUPPORT_VEHICLE,
    });
  for (const mount of mounted)
    if (isVehicleDumperId(mount.id) && mount.weight === null) {
      unresolvedMountIds.push(mount.instanceId);
      issues.push(`Mount ${mount.instanceId}: invalid dumper cargo size`);
    }
  // MiscType.java:563-603: the sponson and pintle mechanisms, one owner for the
  // editor and the support handler.
  const smallSupport =
    state.unitType === UnitType.SUPPORT_VEHICLE &&
    state.tonnage !== undefined &&
    isSmallSupportVehicle(state.tonnage);
  const mechanisms = applyVehicleMountMechanismWeights(mounted, {
    isOmni: state.isOmni,
    baseChassisWeight: state.baseChassisSponsonPintleWeight,
    kilograms: smallSupport,
  });
  for (const mount of mounted)
    if (isVehicleMechanismMountId(mount.id) && mount.weight === null)
      unresolvedMountIds.push(mount.instanceId);
  if (mechanisms.sponsonUnavailable)
    issues.push('Sponson mechanism mass is unavailable or invalid');
  if (mechanisms.pintleUnavailable)
    issues.push('Pintle mechanism mass is unavailable or invalid');
  let equipment = sum(mounted, 'Equipment');
  if (smallSupport && state.tonnage !== undefined) {
    for (const mount of mounted) {
      if (!mount.weapon) continue;
      const clips = smallSupportClipWeight(
        mount.id,
        mount.sourceId,
        state.tonnage,
      );
      if (clips === undefined) {
        unresolvedMountIds.push(mount.instanceId);
        issues.push(
          `Mount ${mount.instanceId}: unresolved clip ammunition mass`,
        );
        equipment = null;
      } else if (equipment !== null) equipment += clips;
    }
  }
  const heatLoad = sumVehicleHeatLoad(mounted, {
    year: state.year,
    engineType: state.engineType,
  });
  const primary = mounted.filter((mount) => mount.inPrimaryTurret);
  const secondary = mounted.filter((mount) => mount.inSecondaryTurret);
  const turretMounted = sum(primary, 'Primary mounted equipment');
  const secondaryTurretMounted = sum(secondary, 'Secondary mounted equipment');
  const turretEquipment = sum(
    primary.filter((mount) => !mount.isAmmunition),
    'Primary mechanism basis',
  );
  const secondaryTurretEquipment = sum(
    secondary.filter((mount) => !mount.isAmmunition),
    'Secondary mechanism basis',
  );
  const energyWeapons = sum(
    mounted.filter((mount) => mount.needsAmplifier),
    'Power amplifier basis',
  );
  const mechanism = (
    cfg: ITurretConfiguration | null,
    basis: number | null,
    baseChassisWeight: number | undefined,
    location: VehicleLocation,
  ) => {
    const type = cfg?.type ?? TurretType.NONE;
    const s = getVehicleTurretMechanismFigures({
      type,
      equipmentWeight: basis,
      isOmni: state.isOmni,
      baseChassisWeight,
      isSupportVehicle: state.unitType === UnitType.SUPPORT_VEHICLE,
    });
    const kilograms = turretRoundsToKilogram(location, smallSupport);
    if (!kilograms || basis === null || s.issues.length) return s;
    const w = computeTurretWeight(type, basis, true);
    if (Number.isFinite(w)) return { ...s, weight: w, required: w };
    return getVehicleTurretMechanismFigures({ type, equipmentWeight: NaN });
  };
  const primaryMechanism = mechanism(
    state.turret,
    turretEquipment,
    state.baseChassisTurretWeight,
    VehicleLocation.TURRET,
  );
  const secondaryMechanism = mechanism(
    state.secondaryTurret,
    secondaryTurretEquipment,
    state.baseChassisSecondaryTurretWeight,
    VehicleLocation.TURRET_2,
  );
  issues.push(
    ...primaryMechanism.issues.map((issue) => `Primary turret: ${issue}`),
    ...secondaryMechanism.issues.map((issue) => `Secondary turret: ${issue}`),
  );
  const mounts: VehicleMountFigure[] = mounted.map((mount) => ({
    instanceId: mount.instanceId,
    id: mount.id,
    sourceId: mount.sourceId,
    item: mount.item,
    weapon: mount.weapon,
    isAmmunition: mount.isAmmunition,
    weight: mount.weight,
    location: String(mount.location),
    pintleMounted: mount.pintleMounted,
  }));
  const fireControlAllowance =
    isSupport && state.isOmni
      ? evaluateSupportFireControlAllowance({
          isSupportVehicle: true,
          isOmni: true,
          ...getSupportFireControlFactsFromMounts(mounts),
          baseChassisFireConWeight: state.baseChassisFireConWeight,
        })
      : undefined;
  const combatTerms = isSupport
    ? undefined
    : computeTestTankMountedTerms(
        mounted.map((mount) => ({
          item: mount.item,
          isExplicitAmmo: itemAt(state.equipment, mount.order).isAmmo === true,
          weight: mount.weight,
        })),
        issues,
      );
  return {
    rawWeaponHeat: heatLoad,
    equipment,
    ...(combatTerms ?? {}),
    turretEquipment,
    secondaryTurretEquipment,
    turretMounted,
    secondaryTurretMounted,
    energyWeapons,
    turret: primaryMechanism.weight,
    secondaryTurret: secondaryMechanism.weight,
    primarySummary: primaryMechanism,
    secondarySummary: secondaryMechanism,
    primaryAllowanceOverloaded: primaryMechanism.allowanceOverloaded,
    secondaryAllowanceOverloaded: secondaryMechanism.allowanceOverloaded,
    ...(fireControlAllowance === undefined
      ? {}
      : { fireControlAllowanceOverloaded: fireControlAllowance.overloaded }),
    unresolvedMountIds,
    issues,
    mounts,
  };
}

/** Preserve the existing weight result shape for validation and status consumers. */
export function computeVehicleMountedWeightBreakdown(
  state: VehicleMountedWeightState,
  resolve: EquipmentResolver,
): VehicleMountedWeightBreakdown {
  const {
    rawWeaponHeat: _heat,
    primarySummary: _primary,
    secondarySummary: _secondary,
    mounts: _mounts,
    ...weights
  } = computeVehicleMountedWeightFigures(state, resolve);
  return weights;
}
