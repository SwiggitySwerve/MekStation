import type {
  GroundMotionType,
  IAerospaceMovement,
  IGroundMovement,
} from '@/types/unit/BaseUnitInterfaces';

/**
 * Contract JSON -> BV dispatcher input (vehicles and aerospace): the mapper between
 * converter output (`id`/`location` rows, `armor.byLocation` / `armor.byArc`) and the
 * domain shape `calculateBattleValueForUnit` reads. It decides no BV rule.
 *
 * Tank mount flags and primary turret presence use the vehicle construction owner.
 * A sponson mount does not install a primary turret. A VTOL gets a chin turret
 * and nothing is rear-mounted; a Support Vehicle has no turret. Unknown spellings throw instead of
 * defaulting (the handlers default to BODY / Tracked, hiding a converter fault).
 */
import { mapHeatSinkType } from '@/services/conversion/ValueMappings';
import { resolveVehicleContractLocation } from '@/services/conversion/vehicleContractLocations';
import {
  getFamilyForUnitType,
  UNIT_DEFINITION_FAMILIES,
} from '@/services/units/unitLoaderService/definitionTypes';
import {
  isAerospace,
  isConventionalFighter,
  isSmallCraft,
} from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  isVehicleUnitShape,
  TurretType,
  type IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';
import { parseVehicleEditor } from '@/types/unit/VehicleSerialization';
import {
  getVehicleArmoredLocations,
  getVehicleArmorProfile,
} from '@/utils/construction/vehicle/armorLimits';
import {
  getPrimaryVehicleTurretType,
  getVehicleMountFlags,
} from '@/utils/construction/vehicle/equipmentMounts';
import { resolveVehicleTechSide } from '@/utils/construction/vehicle/introYear';
import { getInstalledVehicleTurretType } from '@/utils/construction/vehicle/turret';
import {
  requireNonNegativeVehicleFact,
  requireValidVehicleArmorPoints,
  requireValidVehicleMotionType,
  requireValidVehicleTonnage,
  validateVehicleSupportBarRating,
} from '@/utils/construction/vehicle/vehicleBVAdapter';
import { hasVehicleStealth } from '@/utils/construction/vehicle/vehicleBVMovement';

import type { ICapitalShipBVUnit } from './aerospace/capitalShipBV';
import type { IDropShipBVUnit } from './aerospace/dropShipBV';

import { isCapitalShipBVType } from './aerospace/aerospaceBVTypes';
import { techRoute } from './equipmentBVCatalogData';
import { calculateHeatDissipation } from './heatSinkCalculations';

/** The subset of a converter / `UnitContract` unit this adapter reads. */
export interface IContractBVSource {
  readonly id: string;
  readonly unitType: string;
  readonly subType?: string;
  readonly techBase?: string;
  readonly sourceTechType?: string;
  readonly year?: number;
  readonly tonnage: number;
  readonly motionType?: string;
  readonly movement: Readonly<
    Partial<
      Record<
        'cruiseMP' | 'flankMP' | 'jumpMP' | 'safeThrust' | 'maxThrust',
        number
      >
    >
  >;
  readonly structuralIntegrity?: number;
  readonly heatSinks?: { readonly type: string; readonly count: number };
  readonly cockpit?: string;
  readonly internalType?: number;
  readonly armor: {
    readonly type: string;
    readonly byLocation?: Readonly<Record<string, number>>;
    readonly byArc?: Readonly<Record<string, number>>;
    readonly barRating?: number;
    readonly typeByArc?: Readonly<Record<string, number>>;
    readonly typeByLocation?: Readonly<Record<string, number>>;
    readonly barRatingByLocation?: Readonly<Record<string, number>>;
  };
  readonly equipment?: readonly {
    id: string;
    location: string;
    isRearMounted?: boolean;
    isAmmo?: boolean;
    name?: string;
  }[];
  readonly vehicleEditor?: unknown;
}

/** Domain-shaped vehicle value accepted by `calculateBattleValueForUnit`. */
export interface IContractBVVehicle {
  readonly year?: number;
  readonly structureLocations: readonly string[];
  readonly internalStructureType: string | number;
  readonly hasEnvironmentalSealing?: boolean;
  readonly hasFlotationHull?: boolean;
  readonly hasStealth: boolean;
  readonly unitType:
    | UnitType.VEHICLE
    | UnitType.VTOL
    | UnitType.SUPPORT_VEHICLE;
  readonly tonnage: number;
  readonly motionType: GroundMotionType;
  readonly movement: IGroundMovement;
  readonly totalArmorPoints: number;
  readonly armorByLocation: Readonly<Record<string, number>>;
  readonly armorType: string;
  readonly armorTypeByLocation: Readonly<Record<string, number>>;
  readonly barRatingByLocation: Readonly<Record<string, number>>;
  readonly equipment: readonly IVehicleMountedEquipment[];
  readonly turret?: { readonly type: TurretType };
  readonly chinTurret?: { readonly type: TurretType };
  /** Present only when the source carries a BAR rating (Support Vehicles). */
  readonly barRating?: number;
}

/** Domain-shaped aerospace value accepted by `calculateBattleValueForUnit`. */
export interface IContractBVAerospace {
  readonly armorByArc?: Readonly<Record<string, number>>;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly cockpit?: string;
  readonly barRating?: number;
  readonly heatCapacity?: number;
  readonly isSupportVehicle: boolean;
  readonly techBase?: string;
  readonly sourceTechType?: string;
  readonly year?: number;
  readonly unitType:
    | UnitType.AEROSPACE
    | UnitType.CONVENTIONAL_FIGHTER
    | UnitType.SMALL_CRAFT;
  readonly tonnage: number;
  readonly structuralIntegrity: number;
  readonly movement: IAerospaceMovement;
  /** Calculator lookup key: lower-case, hyphenated (`FERRO_FIBROUS` -> `ferro-fibrous`). */
  readonly armorType: string;
  readonly totalArmorPoints: number;
  readonly equipment: readonly {
    equipmentId: string;
    location: string;
    isRearMounted?: boolean;
  }[];
}

function isCanonicalAerospaceUnitType(
  unitType: string,
): unitType is IContractBVAerospace['unitType'] {
  const candidate = { unitType: unitType as UnitType };
  return (
    isAerospace(candidate) ||
    isConventionalFighter(candidate) ||
    isSmallCraft(candidate)
  );
}

/** Resolve an admitted contract spelling from the family registry to its canonical UnitType. */
function resolveContractUnitType<T extends UnitType>(
  family: 'vehicles' | 'aerospace',
  rawUnitType: string,
  isCanonical: (candidate: string) => candidate is T,
): T {
  const accepted: readonly string[] =
    UNIT_DEFINITION_FAMILIES[family].unitTypes;
  const canonical = accepted.includes(rawUnitType)
    ? accepted.find(
        (candidate): candidate is T =>
          isCanonical(candidate) &&
          (candidate === rawUnitType ||
            candidate.replace(/ /g, '') === rawUnitType),
      )
    : undefined;
  if (!canonical) throw new Error(`Unsupported unitType: ${rawUnitType}`);
  return canonical;
}

/** Converter arc tags (`AERO_LOCATION_MAP` / `SC_LOCATION_MAP`) -> calculator arc strings. */
const AEROSPACE_ARCS: Readonly<Record<string, string>> = {
  NOSE: 'Nose',
  LEFT_WING: 'Left Wing',
  RIGHT_WING: 'Right Wing',
  LEFT_SIDE: 'Left Side',
  RIGHT_SIDE: 'Right Side',
  AFT: 'Aft',
  FUSELAGE: 'Fuselage',
  HULL: 'Fuselage',
  WINGS: 'Wings',
};

/** Shared contract arc projection for BV and combat adapters. */
export function resolveAerospaceContractArc(location: string): string {
  const key = location.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
  return lookup(AEROSPACE_ARCS, key, 'aerospace arc');
}

function requireFact<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`Missing required BV fact: ${name}`);
  return value;
}

function sumValues(values: Readonly<Record<string, number>>) {
  return Object.values(values).reduce((a, b) => a + b, 0);
}

function lookup<T>(
  table: Readonly<Record<string, T>>,
  key: string,
  what: string,
) {
  const value = table[key];
  if (value === undefined) throw new Error(`Unknown ${what}: ${key}`);
  return value;
}

/** The launcher that a name of both sides, such as "LRT 20", means on this unit. */
export function sidedEquipmentId(id: string, clan: boolean): string {
  const route = techRoute(id);
  if (!route || route.CLAN === route.INNER_SPHERE) return id;
  return clan ? route.CLAN : route.INNER_SPHERE;
}

export function contractVehicleToBVUnit(
  unit: IContractBVSource,
): IContractBVVehicle {
  const unitType = resolveContractUnitType(
    'vehicles',
    unit.unitType,
    (candidate): candidate is IContractBVVehicle['unitType'] =>
      isVehicleUnitShape({ unitType: candidate as UnitType }),
  );
  const motionType = requireValidVehicleMotionType(unit.motionType);
  const tonnage = requireValidVehicleTonnage(unit.tonnage);
  if (!unit.movement || typeof unit.movement !== 'object') {
    throw new Error('Missing required BV fact: movement');
  }
  const cruiseMP = requireNonNegativeVehicleFact(
    requireFact(unit.movement.cruiseMP, 'movement.cruiseMP'),
    'movement.cruiseMP',
  );
  const flankMP = requireNonNegativeVehicleFact(
    requireFact(unit.movement.flankMP, 'movement.flankMP'),
    'movement.flankMP',
  );
  const jumpMP = requireNonNegativeVehicleFact(
    unit.movement.jumpMP ?? 0,
    'movement.jumpMP',
  );
  if (
    !unit.armor ||
    typeof unit.armor !== 'object' ||
    Array.isArray(unit.armor)
  ) {
    throw new Error('Missing required BV fact: armor');
  }

  const editor = parseVehicleEditor(
    unit.vehicleEditor,
    unit.equipment?.length ?? 0,
  );
  const isTank = unitType === UnitType.VEHICLE;
  const { clan } = resolveVehicleTechSide({ techBase: unit.techBase ?? '' });
  const equipment = (unit.equipment ?? []).map((item, index) => {
    const location = resolveVehicleContractLocation(item.location);
    const flags = getVehicleMountFlags(
      item.location === 'SPONSON' ? 'Sponson Turret' : location,
    );
    const savedMount = editor?.mounts[index];
    return {
      id: `mount-${index}`,
      equipmentId: savedMount?.sourceIdentity
        ? item.id
        : sidedEquipmentId(item.id, clan),
      ...(savedMount?.sourceIdentity
        ? { sourceIdentity: savedMount.sourceIdentity }
        : {}),
      ...(savedMount?.isAmmo === undefined
        ? {}
        : { isAmmo: savedMount.isAmmo }),
      name: item.id,
      location,
      isRearMounted: savedMount
        ? (item.isRearMounted ?? false)
        : isTank && flags.isRearMounted,
      isTurretMounted: savedMount?.isTurretMounted ?? flags.isTurretMounted,
      isSponsonMounted:
        savedMount?.isSponsonMounted ?? (isTank && flags.isSponsonMounted),
    };
  });

  const hasTurretEquipment = equipment.some((e) => e.isTurretMounted);
  const sourceArmor = requireFact(unit.armor.byLocation, 'armor.byLocation');
  if (
    !sourceArmor ||
    typeof sourceArmor !== 'object' ||
    Array.isArray(sourceArmor)
  ) {
    throw new Error('Invalid required BV fact: armor.byLocation');
  }
  // Armor-entry presence, including 0, installs the turrets as in the handler
  // (BLKTankFile.java:180-192).
  const primaryTurretType = vehicleContractTurretType(unit, editor);
  const armorTypeByLocation: Record<string, number> = {};
  const barRatingByLocation: Record<string, number> = {};
  const statedArmor: Record<string, number> = {};
  for (const [tag, points] of Object.entries(sourceArmor)) {
    const location = resolveVehicleContractLocation(tag, 'armor location');
    if (Object.hasOwn(statedArmor, location)) {
      throw new Error(`Conflicting duplicate armor location: ${tag}`);
    }
    statedArmor[location] = requireValidVehicleArmorPoints(points, tag);
    if (unit.armor.typeByLocation?.[tag] !== undefined)
      armorTypeByLocation[location] = unit.armor.typeByLocation[tag];
    if (unit.armor.barRatingByLocation?.[tag] !== undefined)
      barRatingByLocation[location] = unit.armor.barRatingByLocation[tag];
  }
  validateVehicleSupportBarRating(
    unitType,
    unit.armor.barRating,
    barRatingByLocation,
  );

  // Source BLKs state only installed rows. A custom save also retains empty
  // controls and uninstalled turret points, so its editor layout decides.
  const armorByLocation = editor
    ? Object.fromEntries(
        getVehicleArmoredLocations(
          getVehicleArmorProfile({
            unitType,
            motionType,
            tonnage,
            turret: editor.turret,
            secondaryTurret: editor.secondaryTurret,
          }),
        ).map((location) => [location, statedArmor[location] ?? 0]),
      )
    : statedArmor;

  return {
    unitType,
    year: unit.year,
    structureLocations: Object.keys(armorByLocation),
    internalStructureType: editor?.structureType ?? unit.internalType ?? 0,
    ...(editor && {
      hasEnvironmentalSealing: editor.hasEnvironmentalSealing,
      hasFlotationHull: editor.hasFlotationHull,
    }),
    hasStealth: hasVehicleStealth(unit.armor.type),
    tonnage,
    motionType,
    movement: {
      cruiseMP,
      flankMP,
      jumpMP,
    },
    totalArmorPoints: sumValues(armorByLocation),
    armorByLocation,
    armorType: unit.armor.type,
    armorTypeByLocation,
    barRatingByLocation,
    equipment,
    ...(isTank && primaryTurretType !== undefined
      ? { turret: { type: primaryTurretType } }
      : {}),
    ...(unitType === UnitType.VTOL && hasTurretEquipment
      ? { chinTurret: { type: TurretType.CHIN } }
      : {}),
    ...(unit.armor.barRating !== undefined
      ? { barRating: unit.armor.barRating }
      : {}),
  };
}

/** Installed turret identity, shared by BV transport and combat adaptation. */
export function vehicleContractTurretType(
  unit: IContractBVSource,
  editor = parseVehicleEditor(unit.vehicleEditor, unit.equipment?.length ?? 0),
): TurretType | undefined {
  if (editor) {
    const installed = getInstalledVehicleTurretType(
      editor.turret,
      editor.secondaryTurret,
    );
    return installed === TurretType.NONE ? undefined : installed;
  }
  const byLocation = unit.armor?.byLocation;
  const hasOwnArmorRecord =
    byLocation !== null &&
    typeof byLocation === 'object' &&
    !Array.isArray(byLocation);
  return getPrimaryVehicleTurretType(
    (unit.equipment ?? []).map((item) =>
      resolveVehicleContractLocation(item.location),
    ),
    undefined,
    {
      hasTurret:
        hasOwnArmorRecord &&
        Object.hasOwn(byLocation, 'TURRET') &&
        byLocation.TURRET !== undefined,
      hasSecondTurret:
        hasOwnArmorRecord &&
        Object.hasOwn(byLocation, 'TURRET_2') &&
        byLocation.TURRET_2 !== undefined,
    },
  );
}

/** One armor-fact projection for contract and live editor aerospace inputs. */
export function projectAerospaceBVArmor(
  armor: Pick<IContractBVSource['armor'], 'type' | 'byArc' | 'typeByArc'>,
): Pick<
  IContractBVAerospace,
  'armorType' | 'totalArmorPoints' | 'armorByArc' | 'armorTypeByArc'
> {
  return {
    armorType: armor.type.toLowerCase().replace(/_/g, '-'),
    totalArmorPoints: sumValues(requireFact(armor.byArc, 'armor.byArc')),
    armorByArc: armor.byArc,
    armorTypeByArc: armor.typeByArc,
  };
}

function contractAerospaceArmorFacts(unit: IContractBVSource) {
  const { armorType, totalArmorPoints } = projectAerospaceBVArmor(unit.armor);
  return { armorType, totalArmorPoints };
}

function contractAerospaceToBVUnit(
  unit: IContractBVSource,
): IContractBVAerospace {
  const unitType = resolveContractUnitType(
    'aerospace',
    unit.unitType,
    isCanonicalAerospaceUnitType,
  );
  if (unit.structuralIntegrity === undefined) {
    throw new Error('Aerospace unit has no structuralIntegrity');
  }
  const fixedWingSupport = unit.subType === 'FixedWingSupport';
  return {
    unitType,
    heatCapacity: unit.heatSinks
      ? calculateHeatDissipation(
          mapHeatSinkType(unit.heatSinks.type),
          unit.heatSinks.count,
        )
      : undefined,
    isSupportVehicle: fixedWingSupport,
    ...(unit.cockpit === undefined ? {} : { cockpit: unit.cockpit }),
    ...(fixedWingSupport && unit.armor.barRating !== undefined
      ? { barRating: unit.armor.barRating }
      : {}),
    techBase: unit.techBase,
    sourceTechType: unit.sourceTechType,
    year: unit.year,
    tonnage: unit.tonnage,
    structuralIntegrity: unit.structuralIntegrity,
    movement: {
      safeThrust: requireFact(unit.movement.safeThrust, 'movement.safeThrust'),
      maxThrust: requireFact(unit.movement.maxThrust, 'movement.maxThrust'),
    },
    ...projectAerospaceBVArmor(unit.armor),
    equipment: (unit.equipment ?? []).map((item) => ({
      equipmentId: item.id,
      location: resolveAerospaceContractArc(item.location),
      isRearMounted: item.isRearMounted,
      // A bin can have its launcher's id; these tell them apart.
      isAmmo: item.isAmmo,
      name: item.name,
    })),
  };
}

function contractLargeAerospaceStageFacts(
  unit: IContractBVSource,
): Pick<IDropShipBVUnit, 'maxThrust' | 'heatSinks' | 'cockpit' | 'year'> {
  return {
    year: unit.year,
    ...(unit.movement.maxThrust === undefined
      ? {}
      : { maxThrust: unit.movement.maxThrust }),
    ...(unit.heatSinks
      ? {
          heatSinks: {
            type: mapHeatSinkType(unit.heatSinks.type),
            count: unit.heatSinks.count,
          },
        }
      : {}),
    ...(unit.cockpit === undefined ? {} : { cockpit: unit.cockpit }),
  };
}

/** Route a contract unit to its adapter; throws for any other unitType. */
export function contractUnitToBVUnit(
  unit: IContractBVSource,
):
  | IContractBVVehicle
  | IContractBVAerospace
  | IDropShipBVUnit
  | ICapitalShipBVUnit {
  const family = getFamilyForUnitType(unit.unitType);
  if (
    family === 'capital' &&
    (isCapitalShipBVType(unit.unitType) || unit.unitType === UnitType.DROPSHIP)
  ) {
    const shared = {
      structuralIntegrity: requireFact(
        unit.structuralIntegrity,
        'structuralIntegrity',
      ),
      ...contractAerospaceArmorFacts(unit),
      ...contractLargeAerospaceStageFacts(unit),
      equipment: (unit.equipment ?? []).map((item) => ({
        equipmentId: item.id,
        location: item.location,
      })),
    };
    return unit.unitType === UnitType.DROPSHIP
      ? { unitType: UnitType.DROPSHIP, ...shared }
      : { unitType: unit.unitType, ...shared };
  }
  if (family === 'vehicles') return contractVehicleToBVUnit(unit);
  if (family === 'aerospace') return contractAerospaceToBVUnit(unit);
  throw new Error(`Unsupported unitType: ${unit.unitType}`);
}
