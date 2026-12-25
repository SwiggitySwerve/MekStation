import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { isClanSourceChassis } from '@/services/units/handlers/unitHandlerShared';
import { parseMtfWeaponQuirkLines } from '@/utils/serialization/weaponQuirkParsing';
import {
  evaluateMtfFailedEquipment,
  extractMtfNoCritLines,
} from '@/utils/validation/failedEquipment';

import {
  parseArmor,
  parseEngine,
  parseHeatSinks,
  parseStructure,
} from './MTFParser.components';
import {
  generateUnitId,
  mapArmorType,
  mapCockpitType,
  mapConfiguration,
  mapEngineType,
  mapEraFromYear,
  mapGyroType,
  mapHeatSinkType,
  mapRulesLevel,
  mapTechBase,
} from './MTFParser.mapping';
import { appendSourceWeapons } from './MTFParser.sourceEquipment';
import {
  MtfNumberFormatError,
  findMtfLine,
  javaTrim,
  parseField,
  parseMtfInteger,
} from './MTFParser.types';
import {
  parseCriticalSlots,
  parseFluff,
  parseHeader,
  parseQuirks,
  parseWeapons,
} from './MTFParserHelpers';
import { mixedEngineSide, parseUnlocatedEquipment } from './MTFVocabulary';

/** Why a source component did not become its own identity. Saved with the
 * unit in `mtfSource.diagnostics`, so the fact survives save and reopen. */
export interface IMTFSourceDiagnostic {
  readonly field: 'gyro' | 'cockpit' | 'heatSinks';
  /** The source text, exactly as declared. */
  readonly raw: string;
  /** What the unit holds instead. */
  readonly applied: string;
  /** `java-default`: the pinned loader substitutes a default for this string. */
  readonly reason: 'java-default';
  readonly javaRef: string;
}

export interface IMTFParsedUnit extends ISerializedUnit {
  readonly source?: string;
  /** `Standard` or `Bimodal`, as a LAM file writes it (MtfFile.java:296-306). */
  readonly lamType?: string;
  readonly mtfSource: {
    readonly text: string;
    readonly configuration: string;
    readonly engine?: string;
    readonly armor?: string;
    /** Raw `gyro:`, `cockpit:` and `heat sinks:` values, kept beside the
     * derived identities. Absent when the line is absent or blank. */
    readonly gyro?: string;
    readonly cockpit?: string;
    readonly heatSinks?: string;
    /** Present only when the loader had to default or stand in for a value. */
    readonly diagnostics?: readonly IMTFSourceDiagnostic[];
    /** Raw `nocrit:` payloads preserved from the MTF source (MtfFile.java:1735-1737). Absent when none. */
    readonly noCritLines?: readonly string[];
    /** Exact post-strip source names that failed MTF loader identity resolution
     * (MtfFile.java:1193,1239; Entity.java:710,5186-5188), prior to verifier ignore filtering.
     * Absent when empty. */
    readonly failedEquipment?: readonly string[];
    /** Positive parsed `original era:` year (MtfFile.java:161,335-341,1690-1693).
     * Absent when unset, blank, or non-positive. */
    readonly originalBuildYear?: number;
  };
}

export interface IMTFParseResult {
  readonly success: boolean;
  readonly unit?: IMTFParsedUnit;
  readonly errors: string[];
  readonly warnings: string[];
}

export class MTFParserService {
  parse(mtfContent: string): IMTFParseResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      const lines = mtfContent.split(/\r?\n/);

      if (!parseField(lines, 'chassis')) {
        errors.push('Missing required field: chassis');
        return { success: false, errors, warnings };
      }
      const header = parseHeader(lines);

      // MtfFile.java:363-364 parse `mass:` and `jump mp:` untrimmed.
      const tonnage = parseMtfInteger(findMtfLine(lines, 'mass'), 'mass');
      const engine = parseEngine(lines);
      const structure = parseField(lines, 'structure') || 'IS Standard';
      const parsedStructure = parseStructure(lines, header.config, structure);
      const heatSinks = parseHeatSinks(lines);
      // Java ignores `walk mp:` (MtfFile.java:1722-1724); the unit stores it,
      // so a present value must parse and a missing line stays 0.
      const walkLine = findMtfLine(lines, 'walk mp');
      const walkMP =
        walkLine === undefined
          ? 0
          : parseMtfInteger(walkLine, 'walk mp', walkLine.value.trim());
      const jumpMP = parseMtfInteger(findMtfLine(lines, 'jump mp'), 'jump mp');
      const armor = parseArmor(lines, header.config);
      const equipment = parseWeapons(lines);
      const criticalSlots = parseCriticalSlots(lines);
      // These readers match whole lines, so they read them trimmed, as Java
      // reads every line (MtfFile.java:737).
      const trimmedLines = lines.map(javaTrim);
      const quirks = parseQuirks(trimmedLines);
      const weaponQuirks = parseMtfWeaponQuirkLines(trimmedLines);
      const fluff = parseFluff(trimmedLines);

      const id = generateUnitId(header.chassis, header.model);
      const era = mapEraFromYear(header.year);
      const techBase = mapTechBase(header.techBase);
      const rulesLevel = mapRulesLevel(
        header.rulesLevel,
        findMtfLine(lines, 'rules level'),
      );
      const baseConfig = mapConfiguration(header.config);
      const engineType = mapEngineType(engine.type);
      const armorType = mapArmorType(armor.type);
      const gyroName = parseField(lines, 'gyro') ?? '';
      const cockpitName = parseField(lines, 'cockpit') ?? '';
      const heatSinkLine = parseField(lines, 'heat sinks') ?? '';
      const diagnostics: IMTFSourceDiagnostic[] = [];
      const cockpitRef = 'MtfFile.java:262-269; Mek.java:4935-4950';
      // mek.isClan() in the pinned loader: Clan, or Mixed with a Clan chassis
      // (MtfFile.java:848-890).
      const clanUnit = isClanSourceChassis(header.techBase.trim());
      const gyro = mapGyroType(gyroName);
      const cockpit = mapCockpitType(cockpitName);
      const heatSink = mapHeatSinkType(heatSinks.type, clanUnit);
      const cockpitType = cockpit.type;
      if (engineType.startsWith('UNSUPPORTED_ENGINE:')) {
        warnings.push(`Unsupported MTF engine: ${engine.type}`);
      }
      if (armorType.startsWith('UNSUPPORTED_ARMOR:')) {
        warnings.push(`Unsupported MTF armor: ${armor.type}`);
      }
      // The pinned loader substitutes a default for an unrecognised string
      // instead of refusing the file; so does the importer, and it says so in
      // the import result and on the unit itself (mtfSource.diagnostics).
      if (gyro.defaulted) {
        warnings.push(
          `Unsupported MTF gyro "${gyroName}" loaded as Standard (MtfFile.java:252-259)`,
        );
        diagnostics.push({
          field: 'gyro',
          raw: gyroName,
          applied: gyro.type,
          reason: 'java-default',
          javaRef: 'MtfFile.java:252-259',
        });
      }
      if (cockpit.defaulted) {
        warnings.push(
          `Unsupported MTF cockpit "${cockpitName}" loaded as Standard (MtfFile.java:262-269)`,
        );
        diagnostics.push({
          field: 'cockpit',
          raw: cockpitName,
          applied: cockpitType,
          reason: 'java-default',
          javaRef: cockpitRef,
        });
      }
      if (heatSink.defaulted) {
        warnings.push(
          `Unsupported MTF heat sink "${heatSinks.type}" loaded as Single (MtfFile.java:566-598)`,
        );
        diagnostics.push({
          field: 'heatSinks',
          raw: heatSinkLine,
          applied: heatSink.type,
          reason: 'java-default',
          javaRef: 'MtfFile.java:566-598',
        });
      }

      // MtfFile.java:279: the kit counts only under its exact name.
      const heatSinkKit = parseField(lines, 'heat sink kit');
      const chassisSide = clanUnit ? 'CLAN' : 'INNER_SPHERE';

      const unit: ISerializedUnit = {
        id,
        chassis: header.chassis,
        model: header.model,
        unitType: 'BattleMech',
        configuration: baseConfig,
        techBase,
        rulesLevel,
        era,
        year: header.year,
        tonnage,
        engine: {
          type: engineType,
          rating: engine.rating,
        },
        gyro: {
          type: gyro.type,
        },
        cockpit: cockpitType,
        structure: parsedStructure,
        armor: {
          type: armorType,
          allocation: armor.allocation,
          ...(armor.typeByLocation
            ? { typeByLocation: armor.typeByLocation }
            : {}),
          ...(armor.techBaseByLocation
            ? { techBaseByLocation: armor.techBaseByLocation }
            : {}),
        },
        heatSinks: {
          type: heatSink.type,
          count: heatSinks.count,
        },
        movement: {
          walk: walkMP,
          jump: jumpMP,
        },
        equipment,
        criticalSlots,
        quirks: quirks.length > 0 ? quirks : undefined,
        weaponQuirks:
          Object.keys(weaponQuirks).length > 0 ? weaponQuirks : undefined,
        fluff: Object.keys(fluff).length > 0 ? fluff : undefined,
        isOmni: header.isOmni || undefined,
        baseChassisHeatSinks: header.baseChassisHeatSinks,
        clanName: header.clanname,
        ...(techBase === 'MIXED'
          ? {
              componentTechBases: {
                chassis: chassisSide,
                engine: mixedEngineSide(chassisSide, engine.type),
              },
            }
          : {}),
        ...(heatSinkKit === 'RISC Heat Sink Override Kit'
          ? { riscHeatSinkOverrideKit: true }
          : {}),
        // MtfFile.java:273: only this exact text of the `ejection:` line counts.
        ...(parseField(lines, 'ejection') === 'Full Head Ejection System'
          ? { fullHeadEjection: true }
          : {}),
      };

      const noCritLines = extractMtfNoCritLines(mtfContent);
      // Single owner (failedEquipmentMtf): inspect criticalSlots + nocrit: (MtfFile.java:544-552,803-810,1193,1239).
      // Pass mtfSource.text without duplicating noCritLines so nocrit: entries are evaluated once.
      const loaderFailedEquipment = evaluateMtfFailedEquipment({
        criticalSlots,
        techBase,
        configuration: baseConfig,
        mtfSource: {
          text: mtfContent,
          configuration: header.config,
        },
      }).loaderFailedEquipment;

      const extendedUnit: IMTFParsedUnit = {
        ...unit,
        equipment: [
          ...appendSourceWeapons(unit, warnings),
          ...parseUnlocatedEquipment(trimmedLines),
        ],
        mtfSource: {
          text: mtfContent,
          configuration: header.config,
          engine: parseField(lines, 'engine'),
          armor: parseField(lines, 'armor'),
          ...(gyroName ? { gyro: gyroName } : {}),
          ...(cockpitName ? { cockpit: cockpitName } : {}),
          ...(heatSinkLine ? { heatSinks: heatSinkLine } : {}),
          ...(diagnostics.length ? { diagnostics } : {}),
          ...(noCritLines.length ? { noCritLines } : {}),
          ...(loaderFailedEquipment.length
            ? { failedEquipment: loaderFailedEquipment }
            : {}),
          ...(header.originalBuildYear !== undefined
            ? { originalBuildYear: header.originalBuildYear }
            : {}),
        },
        mulId: header.mulId,
        role: header.role,
        source: header.source,
        lamType: parseField(lines, 'lam') || undefined,
      };

      return {
        success: true,
        unit: extendedUnit,
        errors,
        warnings,
      };
    } catch (e) {
      errors.push(
        e instanceof MtfNumberFormatError ? e.message : `Parse error: ${e}`,
      );
      return { success: false, errors, warnings };
    }
  }
}

const mtfParserServiceFactory: SingletonFactory<MTFParserService> =
  createSingleton((): MTFParserService => new MTFParserService());

export function getMTFParserService(): MTFParserService {
  return mtfParserServiceFactory.get();
}
