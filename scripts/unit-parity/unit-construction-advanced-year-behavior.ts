/**
 * Real production validator behavioral probes for `gameYear` across the 3
 * large/advanced aerospace consumer cells outside ordinary intro-year testing:
 * - `aerospace/TestSmallCraft`        (`SmallCraft`)
 * - `capital/TestSmallCraft`          (`DropShip`)
 * - `capital/TestAdvancedAerospace`   (`JumpShip`, `WarShip`, `SpaceStation`)
 *
 * Unlike the 7 ordinary `hasIncorrectIntroYear` cells (which apply
 * `getIntroYearMargin = 5` in `scripts/unit-parity/unit-construction-year-behavior.ts`),
 * `TestSmallCraft` and `TestAdvancedAerospace` consume `gameYear` solely
 * through the `TestEntity.hasIllegalTechLevels` Stage 1 early-return gate
 * (`TestEntity.java:1248-1253`, literal margin `0`, guarded by
 * `eTechLevel >= eRulesLevel`).
 *
 * Uses factored, minimal, wholly equipment-free (`eq = 0`) native BLK designs
 * with opposite-side uniform `T_ARMOR_AEROSPACE` (`armor_type = 41`) and calls
 * the real production public `assessAerospaceSource(s, validationYear?)`.
 * Never imports margin/sentinel constants, `advancedTechnology`, scratch paths,
 * or committed fixture files. Uses type-only imports from
 * `unit-construction-settings.ts` to avoid circular runtime dependencies.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import { BlkParserService } from '../../packages/engine/src/services/conversion/BlkParserService';
import { UnitType } from '../../packages/engine/src/types/unit/BattleMechInterfaces';
import { assessAerospaceSource } from '../../packages/engine/src/utils/construction/aerospace/sourceValidation';
import {
  BEHAVIOR_GOAL_PINS,
  type BehaviorProbeStatus,
  type IRulePin,
} from './unit-construction-behavior';
import {
  combineOwners,
  probeCellsById,
} from './unit-construction-behavior-core';

export const ADVANCED_YEAR_CELL_IDS = [
  'aerospace/TestSmallCraft',
  'capital/TestSmallCraft',
  'capital/TestAdvancedAerospace',
] as const;

export type AdvancedYearCellId = (typeof ADVANCED_YEAR_CELL_IDS)[number];

export type AdvancedYearSubtype =
  | 'SmallCraft'
  | 'DropShip'
  | 'JumpShip'
  | 'WarShip'
  | 'SpaceStation';

export type AdvancedYearProbeStatus =
  | BehaviorProbeStatus
  | 'non-tech-rejection'
  | 'missing-fact';

export type AdvancedYearProbeCase =
  | 'control-overweight'
  | 'control-same-side-default'
  | 'control-same-side-far-past'
  | 'control-opp-default-legal'
  | 'control-opp-sentinel-minus-one-legal'
  | 'control-opp-sentinel-zero-legal'
  | 'opp-default-early'
  | 'opp-far-past'
  | 'opp-outside-margin-five'
  | 'opp-margin-five'
  | 'opp-before-threshold'
  | 'opp-at-threshold'
  | 'opp-above-threshold'
  | 'opp-sentinel-minus-one-early'
  | 'opp-sentinel-zero-early'
  | 'opp-override-tighten-before'
  | 'opp-override-tighten-at'
  | 'opp-orig-build-before'
  | 'opp-orig-build-at'
  | 'opp-orig-build-rescues-positive'
  | 'opp-low-etl-no-rescue';

export type AdvancedYearBlkMode =
  | 'opp'
  | 'same-side'
  | 'overweight'
  | 'low-etl';

export interface IAdvancedYearLowEtlSpec {
  readonly type: string;
  readonly heatsinks?: number;
  readonly armorTechLevel: 1 | 2;
  readonly cargoTons: number;
  readonly expectedArmorName: string;
}

export interface IAdvancedYearDesignSpec {
  readonly subtype: AdvancedYearSubtype;
  readonly blkUnitType: string;
  readonly expectedMappedUnitType: UnitType;
  readonly name: string;
  readonly model: string;
  readonly tonnage: number;
  readonly motionType: 'Aerodyne' | 'Spheroid';
  readonly designType?: number;
  readonly safeThrust: number;
  readonly structuralIntegrity: number;
  readonly heatsinks: number;
  readonly fuel: number;
  readonly armorArcs: readonly number[];
  readonly kfCore?: number;
  readonly sail?: number;
  readonly crew: number;
  readonly officers: number;
  readonly hasGroundOccupants: boolean;
  readonly crewQuartersTons: number;
  readonly chassisType: string;
  readonly oppArmorTechLevel: 1 | 2;
  readonly sameArmorTechLevel: 1 | 2;
  readonly oppCargoTons: number;
  readonly sameCargoTons: number;
  readonly overweightDeltaTons: number;
  readonly lowEtl: IAdvancedYearLowEtlSpec;
  readonly expectedArmorName: string;
  readonly pinnedEarliest: number;
  readonly pinnedDateCite: string;
}

export interface IAdvancedYearOutcome {
  readonly stage: 'ok' | 'parse-error' | 'unit-type-drift' | 'exception';
  readonly isValid: boolean;
  readonly errors: readonly string[];
  readonly measuredWeight?: number;
  readonly failure?: string;
}

export interface IAdvancedYearEvaluationRequest {
  readonly family: string;
  readonly verifierClass: string;
  readonly subtype: AdvancedYearSubtype;
  readonly probeCase: AdvancedYearProbeCase;
  readonly blkText: string;
  readonly unitYear: number;
  readonly originalBuildYear?: number;
  readonly validationYear?: number;
}

export interface IAdvancedYearBehaviorProbeOptions {
  /** Optional `assessAerospaceSource` override for isolated in-memory testing. */
  readonly assess?: typeof assessAerospaceSource;
  /** Optional case-level evaluator override for mutant-kill testing. */
  readonly evaluate?: (
    req: IAdvancedYearEvaluationRequest,
  ) => IAdvancedYearOutcome;
}

export interface IParsedAdvancedTechArmorError {
  readonly unitLevelLabel: string;
  readonly reportedYear: number;
  readonly armorName: string;
  readonly armorLevelLabel: string;
}

export interface ISubtypeAdvancedYearObservation {
  readonly subtype: AdvancedYearSubtype;
  readonly owner: string;
  readonly expectedArmorName: string;
  readonly pinnedEarliest: number;
  readonly pinnedDateCite: string;
  readonly status: Exclude<AdvancedYearProbeStatus, 'inapplicable'>;
  readonly observed: number | null;
  readonly outcomes: Readonly<
    Partial<Record<AdvancedYearProbeCase, IAdvancedYearOutcome>>
  >;
  readonly reason: string | null;
}

export interface IAdvancedYearCellProbeResult {
  readonly key: 'gameYear';
  readonly family: string;
  readonly verifierClass: string;
  readonly status: AdvancedYearProbeStatus;
  readonly value: number | null;
  readonly owner: string | null;
  readonly javaPin: IRulePin;
  readonly reason: string | null;
  readonly observations: readonly ISubtypeAdvancedYearObservation[];
}

const MM = BEHAVIOR_GOAL_PINS.megamek;

/**
 * Exact `gameYear` call sites via `TestEntity.hasIllegalTechLevels` verified
 * against `config/reference-policy/derivation.json` `goalPins.megamek`
 * (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const ADVANCED_YEAR_RULE_PINS: Readonly<
  Record<'TestSmallCraft' | 'TestAdvancedAerospace', IRulePin>
> = {
  TestSmallCraft: {
    megamekCommit: MM,
    site: 'TestSmallCraft.java:579 -> TestEntity.java:90,301-314,1248-1253,1394-1452,1612-1622',
    xmlSite:
      'TestEntity.java:90,310-314,1251 (default -1 = entity year / originalBuildYear; literal margin=0)',
  },
  TestAdvancedAerospace: {
    megamekCommit: MM,
    site: 'TestAdvancedAerospace.java:680 -> TestEntity.java:90,301-314,1248-1253,1394-1452,1612-1622',
    xmlSite:
      'TestEntity.java:90,310-314,1251 (default -1 = entity year / originalBuildYear; literal margin=0)',
  },
};

export const ADVANCED_YEAR_OWNER =
  'packages/engine/src/utils/construction/aerospace/sourceValidation.ts assessAerospaceSource -> packages/engine/src/utils/construction/aerospace/advancedTechnology.ts advancedAerospaceTechnologyErrors via packages/engine/src/utils/construction/validationYear.ts';

// --- Factored minimal equipment-free native BLK construction -----------------

function formatBlk(
  entries: ReadonlyArray<readonly [string, string | readonly string[]]>,
): string {
  return entries
    .map(([tag, value]) => {
      const body = Array.isArray(value) ? value.join('\n') : value;
      return `<${tag}>\n${body}\n</${tag}>`;
    })
    .join('\n');
}

export const ADVANCED_YEAR_DESIGN_SPECS: Readonly<
  Record<AdvancedYearCellId, readonly IAdvancedYearDesignSpec[]>
> = {
  'aerospace/TestSmallCraft': [
    {
      subtype: 'SmallCraft',
      blkUnitType: 'SmallCraft',
      expectedMappedUnitType: UnitType.SMALL_CRAFT,
      name: 'BareSmallCraft',
      model: 'BSC-1',
      tonnage: 150,
      motionType: 'Aerodyne',
      safeThrust: 4,
      structuralIntegrity: 6,
      heatsinks: 10,
      fuel: 800,
      armorArcs: [40, 40, 40, 40],
      crew: 4,
      officers: 1,
      hasGroundOccupants: false,
      crewQuartersTons: 28,
      chassisType: 'Clan Level 2',
      oppArmorTechLevel: 1,
      sameArmorTechLevel: 2,
      oppCargoTons: 50,
      sameCargoTons: 51.5,
      overweightDeltaTons: 10,
      lowEtl: {
        type: 'IS Level 1',
        armorTechLevel: 2,
        cargoTons: 49.5,
        expectedArmorName: 'Clan Standard Aerospace',
      },
      expectedArmorName: 'IS Standard Aerospace',
      pinnedEarliest: 2425,
      pinnedDateCite:
        'EquipmentType.java:1139-1149 (TA_STANDARD_STRUCTURE ~2430 -> 2425); SmallCraft.java:100-107 (TA_SM_CRAFT Clan 2350); ArmorType.java:1170-1190 (IS Standard Aerospace TechBase.IS, pin 48fcb2f64)',
    },
  ],
  'capital/TestSmallCraft': [
    {
      subtype: 'DropShip',
      blkUnitType: 'Dropship',
      expectedMappedUnitType: UnitType.DROPSHIP,
      name: 'BareDropShip',
      model: 'BDS-1',
      tonnage: 2000,
      motionType: 'Spheroid',
      designType: 1,
      safeThrust: 3,
      structuralIntegrity: 10,
      heatsinks: 49,
      fuel: 3000,
      armorArcs: [70, 70, 70, 70],
      crew: 10,
      officers: 2,
      hasGroundOccupants: true,
      crewQuartersTons: 70,
      chassisType: 'Clan Level 2',
      oppArmorTechLevel: 1,
      sameArmorTechLevel: 2,
      oppCargoTons: 1417.5,
      sameCargoTons: 1420.5,
      overweightDeltaTons: 50,
      lowEtl: {
        type: 'IS Level 1',
        heatsinks: 51,
        armorTechLevel: 2,
        cargoTons: 1396.5,
        expectedArmorName: 'Clan Standard Aerospace',
      },
      expectedArmorName: 'IS Standard Aerospace',
      pinnedEarliest: 2470,
      pinnedDateCite:
        'Dropship.java:418-425 (TA_DROPSHIP Clan 2470 exact; .setISApproximate IS-only); Dropship.java:187-198 (TA_DROPSHIP_COLLAR 2458); ArmorType.java:1170-1190 (IS Standard Aerospace TechBase.IS, pin 48fcb2f64)',
    },
  ],
  'capital/TestAdvancedAerospace': [
    {
      subtype: 'JumpShip',
      blkUnitType: 'Jumpship',
      expectedMappedUnitType: UnitType.JUMPSHIP,
      name: 'BareJumpShip',
      model: 'BJS-1',
      tonnage: 100000,
      motionType: 'Spheroid',
      safeThrust: 0,
      structuralIntegrity: 1,
      heatsinks: 93,
      fuel: 2000,
      armorArcs: [6, 6, 6, 6, 6, 6],
      kfCore: 1,
      sail: 1,
      crew: 12,
      officers: 4,
      hasGroundOccupants: true,
      crewQuartersTons: 84,
      chassisType: 'IS Level 3',
      oppArmorTechLevel: 2,
      sameArmorTechLevel: 1,
      oppCargoTons: 2515,
      sameCargoTons: 2506,
      overweightDeltaTons: 100,
      lowEtl: {
        type: 'IS Level 2',
        armorTechLevel: 2,
        cargoTons: 2515,
        expectedArmorName: 'Clan Standard Aerospace',
      },
      expectedArmorName: 'Clan Standard Aerospace',
      pinnedEarliest: 2425,
      pinnedDateCite:
        'EquipmentType.java:1139-1149 (TA_STANDARD_STRUCTURE ~2430 -> 2425); Jumpship.java:221-231 (TA_JUMPSHIP IS ~2300 -> 2295); ArmorType.java:1192-1211 (Clan Standard Aerospace TechBase.CLAN, pin 48fcb2f64)',
    },
    {
      subtype: 'WarShip',
      blkUnitType: 'Warship',
      expectedMappedUnitType: UnitType.WARSHIP,
      name: 'BareWarShip',
      model: 'BWS-1',
      tonnage: 200000,
      motionType: 'Spheroid',
      safeThrust: 2,
      structuralIntegrity: 40,
      heatsinks: 264,
      fuel: 10000,
      armorArcs: [10, 10, 10, 10, 10, 10],
      kfCore: 1,
      sail: 1,
      crew: 90,
      officers: 15,
      hasGroundOccupants: true,
      crewQuartersTons: 630,
      chassisType: 'IS Level 3',
      oppArmorTechLevel: 2,
      sameArmorTechLevel: 1,
      oppCargoTons: 74238.5,
      sameCargoTons: 74230,
      overweightDeltaTons: 100,
      lowEtl: {
        type: 'IS Level 2',
        armorTechLevel: 2,
        cargoTons: 74238.5,
        expectedArmorName: 'Clan Standard Aerospace',
      },
      expectedArmorName: 'Clan Standard Aerospace',
      pinnedEarliest: 2425,
      pinnedDateCite:
        'EquipmentType.java:1139-1149 (TA_STANDARD_STRUCTURE ~2430 -> 2425); Warship.java:90-96 (TA_WARSHIP ~2295 -> 2290); ArmorType.java:1192-1211 (Clan Standard Aerospace TechBase.CLAN, pin 48fcb2f64)',
    },
    {
      subtype: 'SpaceStation',
      blkUnitType: 'SpaceStation',
      expectedMappedUnitType: UnitType.SPACE_STATION,
      name: 'BareSpaceStation',
      model: 'BSS-1',
      tonnage: 50000,
      motionType: 'Spheroid',
      safeThrust: 0,
      structuralIntegrity: 5,
      heatsinks: 79,
      fuel: 1000,
      armorArcs: [10, 10, 10, 10, 10, 10],
      crew: 60,
      officers: 10,
      hasGroundOccupants: true,
      crewQuartersTons: 420,
      chassisType: 'IS Level 3',
      oppArmorTechLevel: 2,
      sameArmorTechLevel: 1,
      oppCargoTons: 48274,
      sameCargoTons: 48260.5,
      overweightDeltaTons: 100,
      lowEtl: {
        type: 'IS Level 2',
        armorTechLevel: 2,
        cargoTons: 48274,
        expectedArmorName: 'Clan Standard Aerospace',
      },
      expectedArmorName: 'Clan Standard Aerospace',
      pinnedEarliest: 2425,
      pinnedDateCite:
        'EquipmentType.java:1139-1149 (TA_STANDARD_STRUCTURE ~2430 -> 2425); SpaceStation.java:74-78 (TA_SPACE_STATION DATE_ES=2100); ArmorType.java:1192-1211 (Clan Standard Aerospace TechBase.CLAN, pin 48fcb2f64)',
    },
  ],
};

/**
 * Render a minimal, wholly equipment-free (`eq = 0`), exact-mass native BLK
 * document for a large/advanced aerospace subtype probe variant.
 */
export function renderAdvancedYearBlk(
  design: IAdvancedYearDesignSpec,
  params: {
    readonly mode: AdvancedYearBlkMode;
    readonly year: number;
    readonly originalBuildYear?: number;
  },
): string {
  const unitTypeLabel =
    params.mode === 'low-etl' ? design.lowEtl.type : design.chassisType;
  const heatsinks =
    params.mode === 'low-etl'
      ? (design.lowEtl.heatsinks ?? design.heatsinks)
      : design.heatsinks;
  const armorTechLevel =
    params.mode === 'low-etl'
      ? design.lowEtl.armorTechLevel
      : params.mode === 'opp'
        ? design.oppArmorTechLevel
        : design.sameArmorTechLevel;
  const cargoTons =
    params.mode === 'low-etl'
      ? design.lowEtl.cargoTons
      : params.mode === 'opp'
        ? design.oppCargoTons
        : params.mode === 'overweight'
          ? design.sameCargoTons + design.overweightDeltaTons
          : design.sameCargoTons;

  const entries: Array<readonly [string, string | readonly string[]]> = [
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', design.blkUnitType],
    ['Name', design.name],
    ['Model', design.model],
    ['year', String(params.year)],
  ];
  if (params.originalBuildYear !== undefined) {
    entries.push(['originalBuildYear', String(params.originalBuildYear)]);
  }
  entries.push(
    ['type', unitTypeLabel],
    ['Tonnage', String(design.tonnage)],
    ['motion_type', design.motionType],
  );
  if (design.designType !== undefined) {
    entries.push(['designtype', String(design.designType)]);
  }
  entries.push(
    ['SafeThrust', String(design.safeThrust)],
    ['structural_integrity', String(design.structuralIntegrity)],
    ['heatsinks', String(heatsinks)],
    ['sink_type', '0'],
    ['fuel', String(design.fuel)],
    ['armor_type', '41'],
    ['armor_tech_level', String(armorTechLevel)],
    ['armor', design.armorArcs.map(String)],
  );
  if (design.kfCore !== undefined) {
    entries.push(['kf_core', String(design.kfCore)]);
  }
  if (design.sail !== undefined) {
    entries.push(['sail', String(design.sail)]);
  }
  entries.push(
    ['crew', String(design.crew)],
    ['officers', String(design.officers)],
  );
  if (design.hasGroundOccupants) {
    entries.push(['gunners', '0']);
  }
  entries.push(['passengers', '0']);
  if (design.hasGroundOccupants) {
    entries.push(['marines', '0'], ['battlearmor', '0']);
  }
  entries.push(
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        `crewquarters:${design.crewQuartersTons.toFixed(1)}:0:-1::-1:0`,
        `cargobay:${cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  );
  return formatBlk(entries);
}

export function buildAdvancedYearCellDesigns(
  cellId: AdvancedYearCellId,
): readonly IAdvancedYearDesignSpec[] {
  return ADVANCED_YEAR_DESIGN_SPECS[cellId];
}

// --- Exact diagnostic attribution --------------------------------------------

const CONFOUNDING_ERROR_RE =
  /(?:^VAL-[A-Z0-9-]+:|^Weight:\s|^Total armor,|^More armor allocated|^Requires at least\s|^Requires quarters\s|^Unsupported aerospace|^Construction weight unavailable|\b(?:overweight|underweight|failed\s+to\s+load|failed\s+equipment|has\s+intro\s+date\s+of|not\s+available\s+in\s+year|extinct|critical\s*slots?|slot\s+capacity|bay\s+allocation)\b)/i;

const TECH_ARMOR_ERROR_RE =
  /^Armor is illegal at unit's tech level \(([^,]+),\s*(\d+)\):\s*(.+?)\s*\(([^)]+)\)$/;

const INTRO_YEAR_LEAK_RE = /\bhas\s+intro\s+date\s+of\s+\d+\b/i;

const OVERWEIGHT_ERROR_RE = /(?:^Weight:\s|overweight)/i;

/**
 * Parse a canonical `TestEntity.hasIllegalTechLevels` uniform-armor diagnostic
 * (`TestEntity.java:1439`), rejecting confounding or unrelated messages.
 */
export function parseAdvancedTechArmorError(
  message: string,
): IParsedAdvancedTechArmorError | null {
  if (CONFOUNDING_ERROR_RE.test(message)) return null;
  const match = TECH_ARMOR_ERROR_RE.exec(message.trim());
  if (!match) return null;
  const reportedYear = Number.parseInt(match[2], 10);
  if (!Number.isFinite(reportedYear) || reportedYear <= 0) return null;
  const unitLevelLabel = match[1].trim();
  const armorName = match[3].trim();
  const armorLevelLabel = match[4].trim();
  if (!unitLevelLabel || !armorName || !armorLevelLabel) return null;
  return { unitLevelLabel, reportedYear, armorName, armorLevelLabel };
}

export function isAdvancedTechArmorError(message: string): boolean {
  return parseAdvancedTechArmorError(message) !== null;
}

// --- Production evaluator ----------------------------------------------------

const blkParser = new BlkParserService();

function evaluateViaProductionAssess(
  req: IAdvancedYearEvaluationRequest,
  expectedMappedUnitType: UnitType,
  assess: typeof assessAerospaceSource,
): IAdvancedYearOutcome {
  try {
    const parsed = blkParser.parse(req.blkText);
    if (!parsed.success) {
      return {
        stage: 'parse-error',
        isValid: false,
        errors: parsed.error.errors,
        failure: `BLK parse failed: ${parsed.error.errors.join('; ')}`,
      };
    }
    const doc = parsed.data.document;
    if (doc.mappedUnitType !== expectedMappedUnitType) {
      return {
        stage: 'unit-type-drift',
        isValid: false,
        errors: [],
        failure: `unit-type dispatch drift: expected ${expectedMappedUnitType}, got ${String(doc.mappedUnitType)}`,
      };
    }
    const assessment =
      req.validationYear === undefined
        ? assess(doc)
        : assess(doc, req.validationYear);
    return {
      stage: 'ok',
      isValid: assessment.errors.length === 0,
      errors: assessment.errors,
      ...(assessment.measuredWeight !== undefined
        ? { measuredWeight: assessment.measuredWeight }
        : {}),
    };
  } catch (error) {
    return {
      stage: 'exception',
      isValid: false,
      errors: [],
      failure: String(error),
    };
  }
}

// --- Integrity and failure classification ------------------------------------

type FailureStatus = Exclude<
  AdvancedYearProbeStatus,
  'inapplicable' | 'observed'
>;

interface IFailure {
  readonly status: FailureStatus;
  readonly reason: string;
}

const ADVANCED_YEAR_STATUS_PRECEDENCE: readonly Exclude<
  AdvancedYearProbeStatus,
  'inapplicable'
>[] = [
  'drift',
  'refusal',
  'missing-fact',
  'non-tech-rejection',
  'unexpected-skip',
  'unsupported-fallback',
  'observed',
];

function checkOutcomeIntegrity(
  outcome: IAdvancedYearOutcome,
  label: string,
): IFailure | null {
  if (outcome.stage === 'unit-type-drift') {
    return {
      status: 'drift',
      reason: outcome.failure ?? `${label}: unit-type dispatch drift`,
    };
  }
  if (outcome.stage !== 'ok') {
    return {
      status: 'refusal',
      reason: outcome.failure ?? `${label}: failed at stage ${outcome.stage}`,
    };
  }
  if (outcome.isValid !== (outcome.errors.length === 0)) {
    return {
      status: 'drift',
      reason: `${label}: inconsistent validator verdict (isValid=${String(outcome.isValid)} with ${outcome.errors.length} error(s))`,
    };
  }
  return null;
}

function classifySoleArmorTechRejection(
  outcome: IAdvancedYearOutcome,
  expectedArmorName: string,
  expectedUnitYear: number,
  label: string,
): IFailure | null {
  const integrity = checkOutcomeIntegrity(outcome, label);
  if (integrity) return integrity;
  if (outcome.isValid) {
    return {
      status: 'drift',
      reason: `${label}: expected armor tech-level rejection, got valid`,
    };
  }
  const parsed: IParsedAdvancedTechArmorError[] = [];
  const nonTech: string[] = [];
  for (const err of outcome.errors) {
    const p = parseAdvancedTechArmorError(err);
    if (p) parsed.push(p);
    else nonTech.push(err);
  }
  if (nonTech.length > 0) {
    return {
      status: 'non-tech-rejection',
      reason: `${label}: contaminated by non-tech error(s): ${nonTech.join('; ')}`,
    };
  }
  const matchesTarget = (p: IParsedAdvancedTechArmorError) =>
    p.armorName === expectedArmorName && p.reportedYear === expectedUnitYear;
  if (!parsed.some(matchesTarget)) {
    return {
      status: 'missing-fact',
      reason: `${label}: expected armor tech-level error for "${expectedArmorName}" at unitYear=${expectedUnitYear}, got ${outcome.errors.join('; ')}`,
    };
  }
  if (parsed.length !== 1 || !matchesTarget(parsed[0])) {
    return {
      status: 'drift',
      reason: `${label}: expected sole armor tech-level error for "${expectedArmorName}" (${expectedUnitYear}), got ${outcome.errors.join('; ')}`,
    };
  }
  return null;
}

function classifyLegalOutcome(
  outcome: IAdvancedYearOutcome,
  label: string,
  techRejectStatus: FailureStatus,
  techRejectDetail: string,
): IFailure | null {
  const integrity = checkOutcomeIntegrity(outcome, label);
  if (integrity) return integrity;
  if (outcome.isValid) return null;
  const hasNonTech = outcome.errors.some((e) => !isAdvancedTechArmorError(e));
  if (hasNonTech) {
    const hasIntroLeak = outcome.errors.some((e) => INTRO_YEAR_LEAK_RE.test(e));
    return {
      status: hasIntroLeak ? 'drift' : 'non-tech-rejection',
      reason: `${label}: expected valid, got ${outcome.errors.join('; ')}`,
    };
  }
  return {
    status: techRejectStatus,
    reason: `${label}: ${techRejectDetail} (${outcome.errors.join('; ')})`,
  };
}

// --- Subtype probe execution -------------------------------------------------

const LEGAL_CONTROL_YEAR = 3050;
const FAR_PAST_CONTROL_YEAR = 2000;
const FAR_PAST_PROBE_OFFSET = 100;
const MARGIN_FIVE_OFFSET = 5;
const OUTSIDE_MARGIN_FIVE_OFFSET = 6;
const ORIG_BUILD_UNIT_OFFSET = 10;
const ORIG_BUILD_POS_OFFSET = 20;
const LOW_ETL_FUTURE_YEAR = 3150;

function probeSubtypeAdvancedYear(
  family: string,
  verifierClass: string,
  design: IAdvancedYearDesignSpec,
  evaluate: (req: IAdvancedYearEvaluationRequest) => IAdvancedYearOutcome,
): ISubtypeAdvancedYearObservation {
  const outcomes: Partial<Record<AdvancedYearProbeCase, IAdvancedYearOutcome>> =
    {};

  const run = (
    probeCase: AdvancedYearProbeCase,
    mode: AdvancedYearBlkMode,
    unitYear: number,
    validationYear?: number,
    originalBuildYear?: number,
  ): IAdvancedYearOutcome => {
    const blkText = renderAdvancedYearBlk(design, {
      mode,
      year: unitYear,
      ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
    });
    const out = evaluate({
      family,
      verifierClass,
      subtype: design.subtype,
      probeCase,
      blkText,
      unitYear,
      ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
      ...(validationYear !== undefined ? { validationYear } : {}),
    });
    outcomes[probeCase] = out;
    return out;
  };

  const finish = (
    status: Exclude<AdvancedYearProbeStatus, 'inapplicable'>,
    observed: number | null,
    reason: string | null,
  ): ISubtypeAdvancedYearObservation => ({
    subtype: design.subtype,
    owner: ADVANCED_YEAR_OWNER,
    expectedArmorName: design.expectedArmorName,
    pinnedEarliest: design.pinnedEarliest,
    pinnedDateCite: design.pinnedDateCite,
    status,
    observed,
    outcomes,
    reason,
  });

  const E = design.pinnedEarliest;

  // --- Phase 1: Prove liveness, same-side negative controls, and legal controls ---

  const overweight = run(
    'control-overweight',
    'overweight',
    LEGAL_CONTROL_YEAR,
  );
  const overweightIntegrity = checkOutcomeIntegrity(
    overweight,
    `${design.subtype} control-overweight`,
  );
  if (overweightIntegrity) {
    return finish(overweightIntegrity.status, null, overweightIntegrity.reason);
  }
  if (overweight.isValid) {
    return finish(
      'unexpected-skip',
      null,
      'unexpected-skip: overweight liveness control returned isValid=true; refusing to infer gameYear',
    );
  }
  if (!overweight.errors.some((e) => OVERWEIGHT_ERROR_RE.test(e))) {
    return finish(
      'non-tech-rejection',
      null,
      `control-overweight failed without a weight diagnostic (${overweight.errors.join('; ')})`,
    );
  }

  const sameSideDefault = run('control-same-side-default', 'same-side', E - 1);
  const sameSideDefaultCheck = classifyLegalOutcome(
    sameSideDefault,
    `${design.subtype} control-same-side-default(year=${E - 1})`,
    'drift',
    'same-side negative control rejected with tech-level armor error',
  );
  if (sameSideDefaultCheck) {
    return finish(
      sameSideDefaultCheck.status,
      null,
      sameSideDefaultCheck.reason,
    );
  }

  const sameSideFarPast = run(
    'control-same-side-far-past',
    'same-side',
    E - 1,
    FAR_PAST_CONTROL_YEAR,
  );
  const sameSideFarPastCheck = classifyLegalOutcome(
    sameSideFarPast,
    `${design.subtype} control-same-side-far-past(year=${E - 1}, validationYear=${FAR_PAST_CONTROL_YEAR})`,
    'drift',
    'same-side negative control rejected at far-past validationYear (hasIncorrectIntroYear leak or false Stage 2 rejection)',
  );
  if (sameSideFarPastCheck) {
    return finish(
      sameSideFarPastCheck.status,
      null,
      sameSideFarPastCheck.reason,
    );
  }

  const oppDefaultLegal = run(
    'control-opp-default-legal',
    'opp',
    LEGAL_CONTROL_YEAR,
  );
  const oppDefaultLegalCheck = classifyLegalOutcome(
    oppDefaultLegal,
    `${design.subtype} control-opp-default-legal(year=${LEGAL_CONTROL_YEAR})`,
    'drift',
    'opposite-side legal control rejected at year=3050',
  );
  if (oppDefaultLegalCheck) {
    return finish(
      oppDefaultLegalCheck.status,
      null,
      oppDefaultLegalCheck.reason,
    );
  }

  const oppSentinelMinusOneLegal = run(
    'control-opp-sentinel-minus-one-legal',
    'opp',
    LEGAL_CONTROL_YEAR,
    -1,
  );
  const oppSentinelMinusOneLegalCheck = classifyLegalOutcome(
    oppSentinelMinusOneLegal,
    `${design.subtype} control-opp-sentinel-minus-one-legal(year=${LEGAL_CONTROL_YEAR}, validationYear=-1)`,
    'drift',
    'sentinel validationYear=-1 rejected legal year=3050 unit instead of falling back to unitYear',
  );
  if (oppSentinelMinusOneLegalCheck) {
    return finish(
      oppSentinelMinusOneLegalCheck.status,
      null,
      oppSentinelMinusOneLegalCheck.reason,
    );
  }

  const oppSentinelZeroLegal = run(
    'control-opp-sentinel-zero-legal',
    'opp',
    LEGAL_CONTROL_YEAR,
    0,
  );
  const oppSentinelZeroLegalCheck = classifyLegalOutcome(
    oppSentinelZeroLegal,
    `${design.subtype} control-opp-sentinel-zero-legal(year=${LEGAL_CONTROL_YEAR}, validationYear=0)`,
    'drift',
    'sentinel validationYear=0 rejected legal year=3050 unit instead of falling back to unitYear',
  );
  if (oppSentinelZeroLegalCheck) {
    return finish(
      oppSentinelZeroLegalCheck.status,
      null,
      oppSentinelZeroLegalCheck.reason,
    );
  }

  // --- Phase 2: Discriminate active gate, exact threshold E, and forbidden broad margin ---

  const oppDefaultEarly = run('opp-default-early', 'opp', E - 1);
  const oppFarPast = run(
    'opp-far-past',
    'opp',
    E - 1,
    E - FAR_PAST_PROBE_OFFSET,
  );
  const oppOutsideMarginFive = run(
    'opp-outside-margin-five',
    'opp',
    E - 1,
    E - OUTSIDE_MARGIN_FIVE_OFFSET,
  );
  const oppMarginFive = run(
    'opp-margin-five',
    'opp',
    E - 1,
    E - MARGIN_FIVE_OFFSET,
  );
  const oppBeforeThreshold = run('opp-before-threshold', 'opp', E - 1, E - 1);
  const oppAtThreshold = run('opp-at-threshold', 'opp', E - 1, E);
  const oppAboveThreshold = run('opp-above-threshold', 'opp', E - 1, E + 1);

  const phase2Entries: ReadonlyArray<readonly [string, IAdvancedYearOutcome]> =
    [
      ['opp-default-early', oppDefaultEarly],
      ['opp-far-past', oppFarPast],
      ['opp-outside-margin-five', oppOutsideMarginFive],
      ['opp-margin-five', oppMarginFive],
      ['opp-before-threshold', oppBeforeThreshold],
      ['opp-at-threshold', oppAtThreshold],
      ['opp-above-threshold', oppAboveThreshold],
    ];
  for (const [label, out] of phase2Entries) {
    const integrity = checkOutcomeIntegrity(out, `${design.subtype} ${label}`);
    if (integrity) return finish(integrity.status, null, integrity.reason);
  }

  if (
    oppDefaultEarly.isValid &&
    oppFarPast.isValid &&
    oppOutsideMarginFive.isValid &&
    oppMarginFive.isValid &&
    oppBeforeThreshold.isValid
  ) {
    return finish(
      'unsupported-fallback',
      null,
      `all opposite-side early probes accepted through validationYear=${E - FAR_PAST_PROBE_OFFSET} (pinned earliest ${E}); TestEntity.hasIllegalTechLevels gameYear gate is not active in assessAerospaceSource`,
    );
  }

  for (const [label, out] of [
    [`opp-far-past(validationYear=${E - FAR_PAST_PROBE_OFFSET})`, oppFarPast],
    [
      `opp-outside-margin-five(validationYear=${E - OUTSIDE_MARGIN_FIVE_OFFSET})`,
      oppOutsideMarginFive,
    ],
  ] as const) {
    const reject = classifySoleArmorTechRejection(
      out,
      design.expectedArmorName,
      E - 1,
      `${design.subtype} ${label}`,
    );
    if (reject) return finish(reject.status, null, reject.reason);
  }

  if (
    oppMarginFive.isValid ||
    oppBeforeThreshold.isValid ||
    oppDefaultEarly.isValid
  ) {
    const acceptedLabels = [
      oppMarginFive.isValid ? `validationYear=${E - MARGIN_FIVE_OFFSET}` : null,
      oppBeforeThreshold.isValid ? `validationYear=${E - 1}` : null,
      oppDefaultEarly.isValid ? `default(unitYear=${E - 1})` : null,
    ]
      .filter((entry): entry is string => entry !== null)
      .join(', ');
    return finish(
      'drift',
      null,
      `forbidden broad margin or shifted threshold: accepted opposite-side probe before pinned earliest ${E} (${acceptedLabels}); TestEntity.java:1251 requires literal margin=0`,
    );
  }

  for (const [label, out] of [
    [`opp-default-early(unitYear=${E - 1})`, oppDefaultEarly],
    [
      `opp-margin-five(validationYear=${E - MARGIN_FIVE_OFFSET})`,
      oppMarginFive,
    ],
    [`opp-before-threshold(validationYear=${E - 1})`, oppBeforeThreshold],
  ] as const) {
    const reject = classifySoleArmorTechRejection(
      out,
      design.expectedArmorName,
      E - 1,
      `${design.subtype} ${label}`,
    );
    if (reject) return finish(reject.status, null, reject.reason);
  }

  if (!oppAtThreshold.isValid) {
    const hasNonTech = oppAtThreshold.errors.some(
      (e) => !isAdvancedTechArmorError(e),
    );
    if (hasNonTech) {
      return finish(
        'non-tech-rejection',
        null,
        `${design.subtype} opp-at-threshold(validationYear=${E}): contaminated by non-tech error(s): ${oppAtThreshold.errors.join('; ')}`,
      );
    }
    if (oppAboveThreshold.isValid) {
      return finish(
        'drift',
        null,
        `${design.subtype} opp-at-threshold(validationYear=${E}): rejected at exact earliest ${E} while accepting ${E + 1} (strict-inequality or off-by-one drift)`,
      );
    }
    return finish(
      'unsupported-fallback',
      null,
      `${design.subtype} opp-at-threshold(validationYear=${E}): positive validationYear override did not relax unitYear=${E - 1} (${oppAtThreshold.errors.join('; ')})`,
    );
  }

  const aboveCheck = classifyLegalOutcome(
    oppAboveThreshold,
    `${design.subtype} opp-above-threshold(validationYear=${E + 1})`,
    'drift',
    `rejected above earliest threshold ${E + 1}`,
  );
  if (aboveCheck) return finish(aboveCheck.status, null, aboveCheck.reason);

  // --- Phase 3: Sentinels -1/0 on failing side & positive override tighten ---

  const oppSentinelMinusOneEarly = run(
    'opp-sentinel-minus-one-early',
    'opp',
    E - 1,
    -1,
  );
  if (
    oppSentinelMinusOneEarly.stage === 'ok' &&
    oppSentinelMinusOneEarly.isValid
  ) {
    return finish(
      'drift',
      null,
      `${design.subtype} opp-sentinel-minus-one-early: validationYear=-1 accepted unitYear=${E - 1} instead of falling back to unitYear`,
    );
  }
  const minusOneEarlyCheck = classifySoleArmorTechRejection(
    oppSentinelMinusOneEarly,
    design.expectedArmorName,
    E - 1,
    `${design.subtype} opp-sentinel-minus-one-early(unitYear=${E - 1}, validationYear=-1)`,
  );
  if (minusOneEarlyCheck) {
    return finish(minusOneEarlyCheck.status, null, minusOneEarlyCheck.reason);
  }

  const oppSentinelZeroEarly = run('opp-sentinel-zero-early', 'opp', E - 1, 0);
  if (oppSentinelZeroEarly.stage === 'ok' && oppSentinelZeroEarly.isValid) {
    return finish(
      'drift',
      null,
      `${design.subtype} opp-sentinel-zero-early: validationYear=0 accepted unitYear=${E - 1} instead of falling back to unitYear`,
    );
  }
  const zeroEarlyCheck = classifySoleArmorTechRejection(
    oppSentinelZeroEarly,
    design.expectedArmorName,
    E - 1,
    `${design.subtype} opp-sentinel-zero-early(unitYear=${E - 1}, validationYear=0)`,
  );
  if (zeroEarlyCheck) {
    return finish(zeroEarlyCheck.status, null, zeroEarlyCheck.reason);
  }

  const oppOverrideTightenBefore = run(
    'opp-override-tighten-before',
    'opp',
    LEGAL_CONTROL_YEAR,
    E - 1,
  );
  const tightenIntegrity = checkOutcomeIntegrity(
    oppOverrideTightenBefore,
    `${design.subtype} opp-override-tighten-before`,
  );
  if (tightenIntegrity) {
    return finish(tightenIntegrity.status, null, tightenIntegrity.reason);
  }
  if (oppOverrideTightenBefore.isValid) {
    return finish(
      'unsupported-fallback',
      null,
      `${design.subtype} opp-override-tighten-before: positive validationYear=${E - 1} failed to tighten legal unitYear=${LEGAL_CONTROL_YEAR}`,
    );
  }
  const tightenBeforeCheck = classifySoleArmorTechRejection(
    oppOverrideTightenBefore,
    design.expectedArmorName,
    LEGAL_CONTROL_YEAR,
    `${design.subtype} opp-override-tighten-before(unitYear=${LEGAL_CONTROL_YEAR}, validationYear=${E - 1})`,
  );
  if (tightenBeforeCheck) {
    return finish(tightenBeforeCheck.status, null, tightenBeforeCheck.reason);
  }

  const oppOverrideTightenAt = run(
    'opp-override-tighten-at',
    'opp',
    LEGAL_CONTROL_YEAR,
    E,
  );
  const tightenAtCheck = classifyLegalOutcome(
    oppOverrideTightenAt,
    `${design.subtype} opp-override-tighten-at(unitYear=${LEGAL_CONTROL_YEAR}, validationYear=${E})`,
    'drift',
    `positive validationYear=${E} rejected at exact threshold ${E}`,
  );
  if (tightenAtCheck) {
    return finish(tightenAtCheck.status, null, tightenAtCheck.reason);
  }

  // --- Phase 4: originalBuildYear exact threshold & anyMatch rescue ---

  const origUnitYear = E - ORIG_BUILD_UNIT_OFFSET;
  const oppOrigBefore = run(
    'opp-orig-build-before',
    'opp',
    origUnitYear,
    -1,
    E - 1,
  );
  const origBeforeIntegrity = checkOutcomeIntegrity(
    oppOrigBefore,
    `${design.subtype} opp-orig-build-before`,
  );
  if (origBeforeIntegrity) {
    return finish(origBeforeIntegrity.status, null, origBeforeIntegrity.reason);
  }
  if (oppOrigBefore.isValid) {
    return finish(
      'drift',
      null,
      `${design.subtype} opp-orig-build-before: originalBuildYear=${E - 1} wrongly rescued unitYear=${origUnitYear} before pinned earliest ${E}`,
    );
  }
  const origBeforeCheck = classifySoleArmorTechRejection(
    oppOrigBefore,
    design.expectedArmorName,
    origUnitYear,
    `${design.subtype} opp-orig-build-before(unitYear=${origUnitYear}, originalBuildYear=${E - 1}, validationYear=-1)`,
  );
  if (origBeforeCheck) {
    return finish(origBeforeCheck.status, null, origBeforeCheck.reason);
  }

  const oppOrigAt = run('opp-orig-build-at', 'opp', origUnitYear, -1, E);
  const origAtCheck = classifyLegalOutcome(
    oppOrigAt,
    `${design.subtype} opp-orig-build-at(unitYear=${origUnitYear}, originalBuildYear=${E}, validationYear=-1)`,
    'unsupported-fallback',
    `originalBuildYear=${E} failed to rescue unitYear=${origUnitYear} under validationYear=-1`,
  );
  if (origAtCheck) return finish(origAtCheck.status, null, origAtCheck.reason);

  const oppOrigRescuesPositive = run(
    'opp-orig-build-rescues-positive',
    'opp',
    origUnitYear,
    E - ORIG_BUILD_POS_OFFSET,
    E,
  );
  const origRescuesPosCheck = classifyLegalOutcome(
    oppOrigRescuesPositive,
    `${design.subtype} opp-orig-build-rescues-positive(unitYear=${origUnitYear}, originalBuildYear=${E}, validationYear=${E - ORIG_BUILD_POS_OFFSET})`,
    'drift',
    `originalBuildYear=${E} failed to rescue alongside positive validationYear=${E - ORIG_BUILD_POS_OFFSET} (TestEntity.java:1615-1618 anyMatch)`,
  );
  if (origRescuesPosCheck) {
    return finish(origRescuesPosCheck.status, null, origRescuesPosCheck.reason);
  }

  // --- Phase 5: eTechLevel >= eRulesLevel Stage 1 precondition guard ---

  const oppLowEtl = run(
    'opp-low-etl-no-rescue',
    'low-etl',
    LEGAL_CONTROL_YEAR,
    LOW_ETL_FUTURE_YEAR,
  );
  const lowEtlIntegrity = checkOutcomeIntegrity(
    oppLowEtl,
    `${design.subtype} opp-low-etl-no-rescue`,
  );
  if (lowEtlIntegrity) {
    return finish(lowEtlIntegrity.status, null, lowEtlIntegrity.reason);
  }
  if (oppLowEtl.isValid) {
    return finish(
      'drift',
      null,
      `${design.subtype} opp-low-etl-no-rescue: eTechLevel < eRulesLevel was wrongly rescued by validationYear=${LOW_ETL_FUTURE_YEAR} (TestEntity.java:1251 precondition)`,
    );
  }
  const lowEtlCheck = classifySoleArmorTechRejection(
    oppLowEtl,
    design.lowEtl.expectedArmorName,
    LEGAL_CONTROL_YEAR,
    `${design.subtype} opp-low-etl-no-rescue(type=${design.lowEtl.type}, validationYear=${LOW_ETL_FUTURE_YEAR})`,
  );
  if (lowEtlCheck) return finish(lowEtlCheck.status, null, lowEtlCheck.reason);

  return finish('observed', -1, null);
}

// --- Cell dispatch and LocalSetting adapter ----------------------------------

function isAdvancedYearCellId(cellId: string): cellId is AdvancedYearCellId {
  return (ADVANCED_YEAR_CELL_IDS as readonly string[]).includes(cellId);
}

/**
 * Probe `gameYear` across every concrete subtype in one of the 3 advanced
 * aerospace consumer cells (`aerospace/TestSmallCraft`,
 * `capital/TestSmallCraft`, `capital/TestAdvancedAerospace`), returning
 * `undefined` outside those three cells.
 */
export function probeCellAdvancedGameYear(
  family: string,
  verifierClass: string,
  options: IAdvancedYearBehaviorProbeOptions = {},
): IAdvancedYearCellProbeResult | undefined {
  const cellId = `${family}/${verifierClass}`;
  if (!isAdvancedYearCellId(cellId)) return undefined;

  const javaPin =
    ADVANCED_YEAR_RULE_PINS[
      verifierClass as 'TestSmallCraft' | 'TestAdvancedAerospace'
    ];
  const assess = options.assess ?? assessAerospaceSource;
  const designs = buildAdvancedYearCellDesigns(cellId);

  const observations = designs.map((design) => {
    const evaluator =
      options.evaluate ??
      ((req: IAdvancedYearEvaluationRequest) =>
        evaluateViaProductionAssess(
          req,
          design.expectedMappedUnitType,
          assess,
        ));
    return probeSubtypeAdvancedYear(family, verifierClass, design, evaluator);
  });

  const nonObserved = observations.filter((o) => o.status !== 'observed');
  if (nonObserved.length > 0) {
    const status =
      ADVANCED_YEAR_STATUS_PRECEDENCE.find((candidate) =>
        nonObserved.some((o) => o.status === candidate),
      ) ?? 'drift';
    return {
      key: 'gameYear',
      family,
      verifierClass,
      status,
      value: null,
      owner: null,
      javaPin,
      reason: nonObserved
        .map((o) => `${o.subtype} (${o.status}): ${o.reason ?? 'unknown'}`)
        .join(' | '),
      observations,
    };
  }

  const values = new Set(observations.map((o) => o.observed));
  if (values.size !== 1 || observations[0]?.observed === null) {
    return {
      key: 'gameYear',
      family,
      verifierClass,
      status: 'drift',
      value: null,
      owner: null,
      javaPin,
      reason: `subtype disagreement inside ${cellId}: ${observations.map((o) => `${o.subtype}=${String(o.observed)}`).join(', ')}`,
      observations,
    };
  }

  return {
    key: 'gameYear',
    family,
    verifierClass,
    status: 'observed',
    value: observations[0].observed,
    owner: combineOwners(observations.map((o) => o.owner)),
    javaPin,
    reason: null,
    observations,
  };
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for `gameYear` across the 3 advanced aerospace
 * cells (`aerospace/TestSmallCraft`, `capital/TestSmallCraft`,
 * `capital/TestAdvancedAerospace`), and `undefined` outside those 3 cells or
 * for any other setting key.
 */
export function advancedYearBehaviorLocalSetting(
  key: string,
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: IAdvancedYearBehaviorProbeOptions = {},
): LocalSetting | undefined {
  if (key !== 'gameYear') return undefined;
  const result = probeCellAdvancedGameYear(
    ctx.family,
    ctx.verifierClass,
    options,
  );
  if (!result) return undefined;
  if (result.status === 'observed' && result.value !== null && result.owner) {
    return { value: result.value, owner: result.owner };
  }
  return {
    gap: `${result.status}: ${result.reason ?? `unable to observe gameYear for ${ctx.family}/${ctx.verifierClass}`}`,
  };
}

/** Probe all 3 advanced aerospace `gameYear` cells. */
export function probeAllAdvancedYearBehaviorCells(
  options: IAdvancedYearBehaviorProbeOptions = {},
): Record<AdvancedYearCellId, IAdvancedYearCellProbeResult> {
  return probeCellsById(ADVANCED_YEAR_CELL_IDS, (family, verifierClass) => {
    const result = probeCellAdvancedGameYear(family, verifierClass, options);
    if (!result) {
      throw new Error(
        `Expected advanced gameYear cell probe for ${family}/${verifierClass}`,
      );
    }
    return result;
  });
}
