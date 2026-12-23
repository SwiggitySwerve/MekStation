/**
 * Source-driven aerospace & capital chassis/drive/controls/fuel owner.
 *
 * Covers MegaMek `TestAero` (AeroSpaceFighter, ConvFighter), `TestSmallCraft`
 * (SmallCraft, DropShip), and `TestAdvancedAerospace` (JumpShip, WarShip,
 * SpaceStation) from a typed `IBlkDocument` projection. Explicitly excludes
 * `FixedWingSupport` (routed to `TestSupportVehicle`).
 *
 * All rules are pinned to MegaMek commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  readBlkFieldLines,
  findBlkField,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import {
  decodeBlkConstructionEngine,
  isClanBlkEngine,
} from '@/services/conversion/blkEngineIdentity';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { EngineType } from '@/types/construction/EngineType';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import { isFusionEngine } from '../engineCalculations';
import {
  capitalDriveWeight,
  capitalGravDeckWeight,
  capitalLFBatteryWeight,
  capitalSailWeight,
} from './capitalStructure';
import { aerospaceFuelWeight } from './fuelCalculations';
import { aerospaceStructureTons } from './siCalculations';
import { aerospaceControlsTons } from './sourceControls';
import { aerospaceEngineTons } from './sourceWeight';

export {
  aerospaceControlsTons,
  type AerospaceControlsTonsInput,
} from './sourceControls';

import {
  type AerospaceCapitalChassisFamily,
  type AerospaceFighterChassisFamily,
  type AerospaceSmallCraftChassisFamily,
  DEFAULT_JUMP_RANGE,
  hasSailByDefault,
  resolveAerospaceChassisFamily,
  isAerospaceSourcePrimitive,
  resolveCapitalDriveCoreType,
} from './sourceFamily';

export {
  resolveAerospaceChassisFamily,
  isAerospaceSourcePrimitive,
} from './sourceFamily';

/** Typed BLK source projection accepted by source-driven aerospace chassis owners. */
export type AerospaceChassisSource = Pick<
  IBlkDocument,
  'unitType' | 'tonnage' | 'year' | 'type' | 'rawTags'
> &
  Partial<
    Pick<
      IBlkDocument,
      | 'originalBuildYear'
      | 'motionType'
      | 'safeThrust'
      | 'heatsinks'
      | 'fuel'
      | 'structuralIntegrity'
      | 'engineType'
      | 'armorType'
      | 'cockpitType'
      | 'designType'
      | 'lifeBoat'
      | 'escapePod'
    >
  >;

export interface IFighterSourceChassis {
  readonly verifier: 'TestAero';
  readonly family: AerospaceFighterChassisFamily;
  readonly primitive: boolean;
  readonly originalBuildYear: number;
  readonly engineType: EngineType | null;
  readonly structure: 0;
  readonly engine: number;
  readonly controls: number;
  readonly fuel: number;
  /** Engine-integral weight-free heat sinks (Engine.java:480-495). */
  readonly freeHeatSinks: number;
  /** ConvFighter VSTOL airframe mass (TestAero.java:473-480); 0 otherwise. */
  readonly vstolMisc: number;
}

export interface ISmallCraftSourceChassis {
  readonly verifier: 'TestSmallCraft';
  readonly family: AerospaceSmallCraftChassisFamily;
  readonly primitive: boolean;
  readonly spheroid: boolean;
  readonly military: boolean;
  readonly originalBuildYear: number;
  readonly structure: number;
  readonly engine: number;
  readonly controls: number;
  readonly fuel: number;
  readonly freeHeatSinks: number;
  readonly heatSinks: number;
  /** Lifeboats + escape pods (7t each; part of TestSmallCraft.getWeightMisc:430). */
  readonly lifeBoats: number;
}

export interface ICapitalSourceChassis {
  readonly verifier: 'TestAdvancedAerospace';
  readonly family: AerospaceCapitalChassisFamily;
  readonly primitive: boolean;
  readonly driveCoreType: number;
  readonly jumpRange: number;
  readonly hasSail: boolean;
  readonly hasLF: boolean;
  readonly originalBuildYear: number;
  readonly structure: number;
  readonly engine: number;
  readonly kfDrive: number;
  readonly lfBattery: number;
  readonly sail: number;
  readonly controls: number;
  readonly fuel: number;
  readonly freeHeatSinks: number;
  readonly heatSinks: number;
  readonly gravDecks: number;
  readonly lifeBoats: number;
}

export type AerospaceSourceChassis =
  | IFighterSourceChassis
  | ISmallCraftSourceChassis
  | ICapitalSourceChassis;

/**
 * Resolve original construction year with MegaMek fallback to intro `year`.
 * MegaMek 48fcb2f64: Entity.java:17917-17922 (`originalBuildYear < 0 ? year : originalBuildYear`).
 */
export function resolveOriginalBuildYear(
  source: Pick<AerospaceChassisSource, 'year' | 'originalBuildYear'>,
): number {
  const original = source.originalBuildYear;
  return original !== undefined && Number.isFinite(original) && original >= 0
    ? original
    : source.year;
}

/**
 * Engine-integral weight-free heat sinks for fighter engines.
 * MegaMek 48fcb2f64: Engine.java:480-495 (Fusion 10, Fission 5, Fuel Cell 1, else 0).
 */
function fighterEngineFreeHeatSinks(engineType: EngineType | null): number {
  if (!engineType) return 0;
  if (isFusionEngine(engineType)) return 10;
  if (engineType === EngineType.FISSION) return 5;
  if (engineType === EngineType.FUEL_CELL) return 1;
  return 0;
}

/**
 * Engine-derived free heat sinks for Small Craft and DropShips.
 * MegaMek 48fcb2f64: TestSmallCraft.java:211-234.
 */
function smallCraftFreeHeatSinks(
  engineTons: number,
  spheroid: boolean,
  primitive: boolean,
  militaryDropShip: boolean,
): number {
  if (spheroid) {
    const factor = primitive ? 1.3 : militaryDropShip ? 6.8 : 1.6;
    return Math.floor(Math.sqrt(engineTons * factor));
  }
  const divisor = primitive ? 75 : militaryDropShip ? 20 : 60;
  return Math.floor(engineTons / divisor);
}

/**
 * Compute standalone source-driven chassis, drive, controls, fuel, structure,
 * and capital grav-deck/sail/LF/lifeboat terms for `TestAero`, `TestSmallCraft`,
 * and `TestAdvancedAerospace` (excluding `FixedWingSupport`).
 *
 * Returns `undefined` when the unit type is unsupported (including
 * `FixedWingSupport`) or when required engine parameters are unsupported.
 */
export function computeAerospaceSourceChassis(
  source: AerospaceChassisSource,
): AerospaceSourceChassis | undefined {
  const family = resolveAerospaceChassisFamily(source.unitType);
  if (!family) return undefined;
  const { tonnage } = source;
  if (!Number.isFinite(tonnage) || tonnage <= 0) return undefined;

  const originalBuildYear = resolveOriginalBuildYear(source);
  const primitive = isAerospaceSourcePrimitive(source);
  const fuelPoints = source.fuel ?? 0;

  if (family === 'aerospaceFighter' || family === 'conventionalFighter') {
    const engineClan = isClanBlkEngine(
      source.unitType,
      source.type,
      readBlkFieldLines(source.rawTags, 'clan_engine')[0],
    );
    const engineType = decodeBlkConstructionEngine(
      source.engineType ?? 0,
      engineClan,
    );
    const safeThrust = source.safeThrust ?? 0;
    const engine =
      family === 'aerospaceFighter'
        ? aerospaceEngineTons({
            family,
            tonnage,
            safeThrust,
            engineType,
            primitiveCockpit: primitive,
          })
        : aerospaceEngineTons({
            family,
            tonnage,
            safeThrust,
            engineType,
          });
    if (engine === undefined) return undefined;

    const freeHeatSinks = fighterEngineFreeHeatSinks(engineType);
    return {
      verifier: 'TestAero',
      family,
      primitive,
      originalBuildYear,
      engineType,
      structure: 0,
      engine,
      controls:
        family === 'aerospaceFighter'
          ? aerospaceControlsTons({
              family,
              cockpitType: source.cockpitType ?? 0,
            })
          : aerospaceControlsTons({ family, tonnage }),
      fuel: aerospaceFuelWeight({ family, fuelPoints }),
      freeHeatSinks,
      // TestAero.java:473-480; BLKConvFighterFile.java:165-166.
      vstolMisc:
        family === 'conventionalFighter' &&
        findBlkField(source.rawTags, 'vstol') !== undefined
          ? ceilToHalfTon(0.05 * tonnage)
          : 0,
    };
  }

  if (family === 'smallCraft' || family === 'dropShip') {
    const clan = isClanSourceChassis(source.type);
    const spheroid = source.motionType?.toLowerCase() === 'spheroid';
    // Aero.java:437-439 & BLKDropshipFile.java:180-184 default designType to MILITARY (1).
    const military = (source.designType ?? 1) === 1;
    const engine = aerospaceEngineTons({
      family,
      tonnage,
      safeThrust: source.safeThrust ?? 0,
      clan,
      originalBuildYear,
    });
    if (engine === undefined) return undefined;

    const freeHeatSinks = smallCraftFreeHeatSinks(
      engine,
      spheroid,
      primitive,
      family === 'dropShip' && military,
    );
    return {
      verifier: 'TestSmallCraft',
      family,
      primitive,
      spheroid,
      military,
      originalBuildYear,
      structure: aerospaceStructureTons({
        family,
        tonnage,
        structuralIntegrity: source.structuralIntegrity ?? 0,
        spheroid,
      }),
      engine,
      controls: aerospaceControlsTons({
        family,
        tonnage,
        primitive,
        originalBuildYear,
      }),
      fuel: aerospaceFuelWeight({
        family,
        tonnage,
        fuelPoints,
        primitive,
        originalBuildYear,
      }),
      freeHeatSinks,
      // TestSmallCraft.java:400-402
      heatSinks: Math.max(0, (source.heatsinks ?? 0) - freeHeatSinks),
      // TestSmallCraft.java:430
      lifeBoats: ((source.lifeBoat ?? 0) + (source.escapePod ?? 0)) * 7,
    };
  }

  // TestAdvancedAerospace: jumpShip, warShip, spaceStation
  const driveCoreType = resolveCapitalDriveCoreType(family, source.rawTags);
  // BLKWarshipFile.java:171-173
  const jumpRange =
    family === 'warShip'
      ? (readBlkInteger(source.rawTags, 'jump_range').value ??
        DEFAULT_JUMP_RANGE)
      : DEFAULT_JUMP_RANGE;
  // BLK*File sail loading
  const sailTag = readBlkInteger(source.rawTags, 'sail').value;
  const hasSail =
    sailTag !== undefined ? sailTag !== 0 : hasSailByDefault(family);
  // BLKJumpshipFile.java:162-164; BLKWarshipFile.java:175-177 (SpaceStation ignores tag)
  const hasLF =
    family !== 'spaceStation' &&
    findBlkField(source.rawTags, 'lithium-fusion') !== undefined;
  // BLKJumpshipFile.java:158 & BLKSpaceStationFile.java:153 always set walkMP = 0
  const safeThrust = family === 'warShip' ? (source.safeThrust ?? 0) : 0;

  const engine = aerospaceEngineTons({
    family,
    tonnage,
    safeThrust,
    primitive,
    originalBuildYear,
  });
  if (engine === undefined) return undefined;

  // TestAdvancedAerospace.java:269-271,453-455
  const freeHeatSinks = Math.floor(
    45 + Math.sqrt(engine * (primitive ? 1 : 2)),
  );
  return {
    verifier: 'TestAdvancedAerospace',
    family,
    primitive,
    driveCoreType,
    jumpRange,
    hasSail,
    hasLF,
    originalBuildYear,
    structure:
      family === 'warShip'
        ? aerospaceStructureTons({
            family,
            tonnage,
            structuralIntegrity: source.structuralIntegrity ?? 0,
          })
        : aerospaceStructureTons({ family, tonnage }),
    engine,
    kfDrive: capitalDriveWeight(tonnage, driveCoreType, jumpRange),
    lfBattery: capitalLFBatteryWeight(tonnage, hasLF),
    sail: capitalSailWeight({
      family,
      tonnage,
      hasSail,
      primitive,
      originalBuildYear,
    }),
    controls: aerospaceControlsTons({
      family,
      tonnage,
      primitive,
      originalBuildYear,
    }),
    fuel: aerospaceFuelWeight({
      family,
      tonnage,
      fuelPoints,
      primitive,
      originalBuildYear,
    }),
    freeHeatSinks,
    heatSinks: Math.max(0, (source.heatsinks ?? 0) - freeHeatSinks),
    gravDecks: capitalGravDeckWeight(
      readBlkFieldLines(source.rawTags, 'grav_decks')
        .flatMap((line) => line.split(/\s+/))
        .map(parseJavaInt)
        .filter((diameter): diameter is number => diameter !== undefined),
      {
        standard: readBlkInteger(source.rawTags, 'grav_deck').value ?? 0,
        large: readBlkInteger(source.rawTags, 'grav_deck_large').value ?? 0,
        huge: readBlkInteger(source.rawTags, 'grav_deck_huge').value ?? 0,
      },
    ),
    // TestAdvancedAerospace.java:491-494
    lifeBoats: ((source.lifeBoat ?? 0) + (source.escapePod ?? 0)) * 7,
  };
}
