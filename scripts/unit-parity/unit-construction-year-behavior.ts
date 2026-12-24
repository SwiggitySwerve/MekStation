/**
 * Real production validator behavioral probes for `showIncorrectIntroYear`,
 * `getIntroYearMargin`, and `gameYear` across the 7 ordinary MegaMek intro-year
 * consumer cells (6 verifier classes, 9 concrete subtypes: `BattleMech`,
 * `ProtoMek`, `BattleArmor`, `Tank`, `VTOL`, `SupportTank`, `AeroSpaceFighter`,
 * `ConvFighter`, `FixedWingSupport`).
 *
 * `SmallCraft`, `AdvancedAerospace`, and `Infantry` are handled outside this
 * intro-year scope (their separate technology checks have their own evidence).
 *
 * Reuses `CELL_DESIGN_SPECS`, `defaultCheckCatalog`, `evaluateProductionDesign`,
 * and shared helpers from `scripts/unit-parity/unit-construction-behavior-core.ts`. Never
 * imports margin/sentinel constants, or uses reference outputs as observations.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */
import type { IRawSerializedUnit } from '../../packages/engine/src/services/units/unitLoaderService';
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import {
  BEHAVIOR_GOAL_PINS,
  defaultCheckCatalog,
  evaluateProductionDesign,
  type BehaviorProbeStatus,
  type IEvaluationRequest,
  type IRulePin,
  type IValidationOutcome,
} from './unit-construction-behavior';
import {
  checkCatalogForCell,
  checkValidControlOutcome,
  classifyOutcomeIntegrity,
  combineOwners,
  probeCellsById,
  replaceBlkTag,
  withVariantPayload,
  type CatalogCheckFn,
} from './unit-construction-behavior-core';
import {
  CELL_DESIGN_SPECS,
  type SubtypeDesignSpec,
} from './unit-construction-behavior-designs';

export type YearSettingKey =
  | 'showIncorrectIntroYear'
  | 'getIntroYearMargin'
  | 'gameYear';

export const YEAR_INTRO_CELL_IDS = [
  'aerospace/TestAero',
  'aerospace/TestSupportVehicle',
  'battlearmor/TestBattleArmor',
  'battlemechs/TestMek',
  'protomeks/TestProtoMek',
  'vehicles/TestSupportVehicle',
  'vehicles/TestTank',
] as const;

export type YearIntroCellId = (typeof YEAR_INTRO_CELL_IDS)[number];

export const YEAR_NON_INTRO_CELL_IDS = [
  'aerospace/TestSmallCraft',
  'capital/TestAdvancedAerospace',
  'capital/TestSmallCraft',
  'infantry/TestInfantry',
] as const;

export type YearNonIntroCellId = (typeof YEAR_NON_INTRO_CELL_IDS)[number];

export type YearProbeStatus =
  | BehaviorProbeStatus
  | 'non-year-rejection'
  | 'missing-fact';

export type YearProbeCase =
  | 'baseline'
  | 'overweight'
  | 'unit-year'
  | 'override-relax'
  | 'override-tighten'
  | 'sentinel-minus-one-legal'
  | 'sentinel-minus-one-early'
  | 'sentinel-zero-legal'
  | 'sentinel-zero-early';

export interface IYearEvaluationRequest {
  readonly family: string;
  readonly verifierClass: string;
  readonly subtype: string;
  readonly probeCase: YearProbeCase;
  readonly unitYear: number;
  readonly validationYear?: number;
  readonly request: IEvaluationRequest;
}

export interface IYearBehaviorProbeOptions {
  readonly checkCatalog?: CatalogCheckFn;
  readonly evaluate?: (req: IYearEvaluationRequest) => IValidationOutcome;
}

export interface IParsedIntroYearError {
  readonly component: string;
  readonly introYear: number;
}

export interface IGameYearCheckOutcomes {
  readonly sentinelMinusOneLegal: IValidationOutcome;
  readonly sentinelMinusOneEarly: IValidationOutcome;
  readonly sentinelZeroLegal: IValidationOutcome;
  readonly sentinelZeroEarly: IValidationOutcome;
  readonly overrideRelax: IValidationOutcome;
  readonly overrideTighten: IValidationOutcome;
}

export interface ISubtypeYearObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly pinnedComponent: string;
  readonly pinnedIntroYear: number;
  readonly pinnedDateCite: string;
  readonly status: Exclude<YearProbeStatus, 'inapplicable'>;
  readonly observed: boolean | number | null;
  readonly observedMargin: number | null;
  readonly legalYear: number | null;
  readonly tooEarlyYear: number | null;
  readonly baseline: IValidationOutcome;
  readonly overweight: IValidationOutcome;
  readonly legalOutcome: IValidationOutcome | null;
  readonly tooEarlyOutcome: IValidationOutcome | null;
  readonly gameYearChecks?: IGameYearCheckOutcomes;
  readonly reason: string | null;
}

export interface IYearCellProbeResult<
  TValue extends boolean | number = boolean | number,
> {
  readonly key: YearSettingKey;
  readonly family: string;
  readonly verifierClass: string;
  readonly status: YearProbeStatus;
  readonly value: TValue | null;
  readonly owner: string | null;
  readonly javaPin: IRulePin | null;
  readonly reason: string | null;
  readonly observations: readonly ISubtypeYearObservation[];
}

export interface ISubtypeYearProbeDesign {
  readonly subtype: string;
  readonly owner: string;
  readonly componentName: string;
  readonly pinnedIntroYear: number;
  readonly pinnedDateCite: string;
  readonly spec: SubtypeDesignSpec;
  readonly withUnitYear: (year: number) => SubtypeDesignSpec;
}

const MM = BEHAVIOR_GOAL_PINS.megamek;

const INTRO_SITE_BY_CLASS: Readonly<
  Record<
    string,
    {
      readonly callSite: string;
      readonly xmlShow: string;
      readonly xmlMargin: string;
    }
  >
> = {
  TestMek: {
    callSite: 'TestMek.java:769',
    xmlShow: 'TestXMLOption.java:82-83,198-199; UnitVerifierOptions.xml:64-66',
    xmlMargin:
      'TestXMLOption.java:85-86,203-204; UnitVerifierOptions.xml:67-69',
  },
  TestProtoMek: {
    callSite: 'TestProtoMek.java:271',
    xmlShow:
      'TestXMLOption.java:82-83,198-199; UnitVerifierOptions.xml:113-115',
    xmlMargin:
      'TestXMLOption.java:85-86,203-204; UnitVerifierOptions.xml:116-118',
  },
  TestTank: {
    callSite: 'TestTank.java:426',
    xmlShow:
      'TestXMLOption.java:82-83,198-199; UnitVerifierOptions.xml:149-151',
    xmlMargin:
      'TestXMLOption.java:85-86,203-204; UnitVerifierOptions.xml:152-154',
  },
  TestSupportVehicle: {
    callSite: 'TestSupportVehicle.java:1221',
    xmlShow:
      'TestXMLOption.java:82-83,198-199; UnitVerifierOptions.xml:149-151',
    xmlMargin:
      'TestXMLOption.java:85-86,203-204; UnitVerifierOptions.xml:152-154',
  },
  TestAero: {
    callSite: 'TestAero.java:828',
    xmlShow: 'TestXMLOption.java:82-83,198-199; EntityVerifier.java:88-89',
    xmlMargin: 'TestXMLOption.java:85-86,203-204; EntityVerifier.java:88-89',
  },
  TestBattleArmor: {
    callSite: 'TestBattleArmor.java:1090',
    xmlShow: 'TestXMLOption.java:82-83,198-199; EntityVerifier.java:91-92',
    xmlMargin: 'TestXMLOption.java:85-86,203-204; EntityVerifier.java:91-92',
  },
};

function buildRulePins(
  makePin: (entry: {
    readonly callSite: string;
    readonly xmlShow: string;
    readonly xmlMargin: string;
  }) => IRulePin,
): Readonly<Record<string, IRulePin>> {
  return Object.fromEntries(
    Object.entries(INTRO_SITE_BY_CLASS).map(([cls, entry]) => [
      cls,
      makePin(entry),
    ]),
  );
}

/**
 * Exact `showIncorrectIntroYear`, `getIntroYearMargin`, and `gameYear` call
 * sites verified against local `goalPins.megamek` (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const YEAR_RULE_PINS: Readonly<
  Record<YearSettingKey, Readonly<Record<string, IRulePin>>>
> = {
  showIncorrectIntroYear: buildRulePins(({ callSite, xmlShow }) => ({
    megamekCommit: MM,
    site: `${callSite} -> TestEntity.java:286-288,1471-1622`,
    xmlSite: xmlShow,
  })),
  getIntroYearMargin: buildRulePins(({ callSite, xmlMargin }) => ({
    megamekCommit: MM,
    site: `${callSite} -> TestEntity.java:291-293,1473,1620-1622`,
    xmlSite: xmlMargin,
  })),
  gameYear: buildRulePins(({ callSite }) => ({
    megamekCommit: MM,
    site: `${callSite} -> TestEntity.java:90,301-314,1612-1622`,
    xmlSite: 'TestEntity.java:90,310-314 (default -1 = entity tech-level year)',
  })),
};

const NON_INTRO_REASONS: Readonly<Record<YearNonIntroCellId, string>> = {
  'aerospace/TestSmallCraft':
    'TestSmallCraft.java:557-595 (pin 48fcb2f64) never calls showIncorrectIntroYear() or hasIncorrectIntroYear()',
  'capital/TestAdvancedAerospace':
    'TestAdvancedAerospace.java:658-695 (pin 48fcb2f64) never calls showIncorrectIntroYear() or hasIncorrectIntroYear()',
  'capital/TestSmallCraft':
    'TestSmallCraft.java:557-595 (pin 48fcb2f64) never calls showIncorrectIntroYear() or hasIncorrectIntroYear()',
  'infantry/TestInfantry':
    'TestInfantry.java:176-205 (pin 48fcb2f64) never calls hasIncorrectIntroYear(), hasIllegalTechLevels(), or getGameYear()',
};

// These verifiers read the date via the tech-level fast path only.
// Its zero-margin date decides whether the full legality scan is necessary.
export const TECH_LEVEL_YEAR_SITES = {
  TestSmallCraft: 'TestSmallCraft.java:579 -> TestEntity.java:1251,1612–1622',
  TestAdvancedAerospace:
    'TestAdvancedAerospace.java:680 -> TestEntity.java:1251,1612–1622',
};

// --- Subtype year-probe builders (strictly derived from CELL_DESIGN_SPECS) ---

interface ISubtypeYearBuilder {
  readonly owner: string;
  readonly componentName: string;
  readonly pinnedIntroYear: number;
  readonly pinnedDateCite: string;
  readonly withUnitYear: (
    spec: SubtypeDesignSpec,
    year: number,
  ) => SubtypeDesignSpec;
}

const blkYearMutator = (
  spec: SubtypeDesignSpec,
  year: number,
): SubtypeDesignSpec => {
  if (spec.kind !== 'blk') {
    throw new Error(`${spec.subtype} year probe requires a BLK design spec`);
  }
  return withVariantPayload(
    spec,
    'baseline',
    replaceBlkTag(spec.baseline, 'year', [String(year)], 'year'),
  );
};

const AERO_INTRO_OWNER = (handler: string): string =>
  `packages/engine/src/services/units/handlers/${handler}.ts validate -> packages/engine/src/services/units/handlers/AbstractUnitTypeHandler.ts validateCommonRules -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts assessAerospaceSource -> packages/engine/src/utils/construction/aerospace/sourceIntroduction.ts validateAerospaceSourceIntroYears via packages/engine/src/utils/construction/validationYear.ts`;

const VEHICLE_INTRO_OWNER = (handler: string): string =>
  `packages/engine/src/services/units/handlers/${handler}.ts validate -> packages/engine/src/utils/construction/vehicle/sourceRules.ts validateVehicleSourceRules -> packages/engine/src/utils/construction/vehicle/introYear.ts vehicleIntroYearErrors via packages/engine/src/utils/construction/validationYear.ts`;

const SUBTYPE_YEAR_BUILDERS: Readonly<Record<string, ISubtypeYearBuilder>> = {
  BattleMech: {
    owner:
      'packages/engine/src/services/validation/UnitValidationOrchestrator.ts validateUnit -> packages/engine/src/services/validation/rules/battlemech/BattleMechIntroductionYear.ts (VAL-BM-011) via packages/engine/src/utils/construction/validationYear.ts & packages/engine/src/utils/construction/equipmentIntroduction.ts',
    componentName: 'ER Medium Laser',
    pinnedIntroYear: 3052,
    pinnedDateCite:
      'weapons/lasers/innerSphere/medium/ISERLaserMedium.java:85-91 (IS prototype 3052 exact, pin 48fcb2f64)',
    withUnitYear: (spec, year) => {
      if (spec.kind !== 'mech') {
        throw new Error('BattleMech year probe requires a mech design spec');
      }
      const equipment = spec.baseline.equipment ?? [];
      const mlIndex = equipment.findIndex((e) => e.id === 'medium-laser');
      if (mlIndex === -1) {
        throw new Error(
          'BattleMech year probe mutation failed: missing baseline medium-laser',
        );
      }
      const mutatedEquip = equipment.map((entry, idx) =>
        idx === mlIndex ? { ...entry, id: 'er-medium-laser' } : entry,
      );
      const mutated: IRawSerializedUnit = {
        ...spec.baseline,
        year,
        equipment: mutatedEquip,
      };
      return withVariantPayload(spec, 'baseline', mutated);
    },
  },
  ProtoMek: {
    owner:
      'packages/engine/src/services/units/handlers/ProtoMechUnitHandler.ts validate -> packages/engine/src/utils/construction/protomech/validation.ts getProtoSourceConstructionErrors -> packages/engine/src/utils/construction/protomech/sourceIntroduction.ts protoIntroductionErrors via packages/engine/src/utils/construction/validationYear.ts',
    componentName: 'Micro Pulse Laser (Clan)',
    pinnedIntroYear: 3054,
    pinnedDateCite:
      'weapons/lasers/clan/CLPulseLaserMicro.java:87-93 (Clan prototype 3059 approx -> 3054, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  BattleArmor: {
    owner:
      'packages/engine/src/services/units/handlers/BattleArmorUnitHandler.ts validate -> packages/engine/src/utils/construction/battlearmor/validation.ts validateBattleArmorSource -> packages/engine/src/utils/construction/battlearmor/sourceIntroduction.ts battleArmorIntroductionErrors via packages/engine/src/utils/construction/validationYear.ts',
    componentName: 'BA Standard (Basic) armor',
    pinnedIntroYear: 2675,
    pinnedDateCite:
      'equipment/ArmorType.java:1421-1447 (IS BA Standard Basic prototype 2680 approx -> 2675, pin 48fcb2f64)',
    // Without its rifle, whose own later date would hide the armor's.
    withUnitYear: (spec, year) => {
      const dated = blkYearMutator(spec, year);
      return dated.kind === 'blk'
        ? {
            ...dated,
            baseline: dated.baseline.replace(
              /<Squad Equipment>[\s\S]*?<\/Squad Equipment>/,
              '',
            ),
          }
        : dated;
    },
  },
  Tank: {
    owner: VEHICLE_INTRO_OWNER('VehicleUnitHandler'),
    componentName: 'AC/10',
    pinnedIntroYear: 2443,
    pinnedDateCite:
      'weapons/autoCannons/innerSphere/ISAC10.java:86-95 (IS prototype 2443 exact, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  VTOL: {
    owner: VEHICLE_INTRO_OWNER('VTOLUnitHandler'),
    componentName: 'AC/10',
    pinnedIntroYear: 2443,
    pinnedDateCite:
      'weapons/autoCannons/innerSphere/ISAC10.java:86-95 (IS prototype 2443 exact, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  SupportTank: {
    owner: VEHICLE_INTRO_OWNER('SupportVehicleUnitHandler'),
    componentName: 'Fusion',
    pinnedIntroYear: 2100,
    pinnedDateCite:
      'equipment/Engine.java:993-997,1029-1030 (SUPPORT_FUSION_TA DATE_ES=2100, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  AeroSpaceFighter: {
    owner: AERO_INTRO_OWNER('AerospaceUnitHandler'),
    componentName: 'Standard Cockpit',
    pinnedIntroYear: 2455,
    pinnedDateCite:
      'units/Aero.java:340-356 (COCKPIT_TA[0] prototype 2460 approx -> 2455, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  ConvFighter: {
    owner: AERO_INTRO_OWNER('ConventionalFighterUnitHandler'),
    componentName: 'Standard Cockpit',
    pinnedIntroYear: 2455,
    pinnedDateCite:
      'units/Aero.java:340-356 (COCKPIT_TA[0] prototype 2460 approx -> 2455, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
  FixedWingSupport: {
    owner: AERO_INTRO_OWNER('FixedWingSupportUnitHandler'),
    componentName: 'Medium Laser',
    pinnedIntroYear: 2290,
    pinnedDateCite:
      'weapons/lasers/innerSphere/medium/ISLaserMedium.java:84-94 (IS prototype 2290 exact, pin 48fcb2f64)',
    withUnitYear: blkYearMutator,
  },
};

export function buildSubtypeYearProbeDesigns(
  cellId: YearIntroCellId,
): readonly ISubtypeYearProbeDesign[] {
  return CELL_DESIGN_SPECS[cellId].map((spec) => {
    const builder = SUBTYPE_YEAR_BUILDERS[spec.subtype];
    if (!builder) {
      throw new Error(
        `No year probe builder registered for subtype ${spec.subtype}`,
      );
    }
    return {
      subtype: spec.subtype,
      owner: builder.owner,
      componentName: builder.componentName,
      pinnedIntroYear: builder.pinnedIntroYear,
      pinnedDateCite: builder.pinnedDateCite,
      spec,
      withUnitYear: (year: number) => builder.withUnitYear(spec, year),
    };
  });
}

// --- Exact intro-year error attribution --------------------------------------

const NON_YEAR_ERROR_RE =
  /(?:^VAL-(?!BM-011\b)[A-Z0-9-]+:|\b(?:VAL-UNIV-\d+|VAL-BM-0(?:0\d|10|1[2-9])|VAL-BA-\w+|overweight|underweight|failed\s+to\s+load|failed\s+equipment|not\s+available\s+in\s+year|extinct|unsupported\s+(?:aerospace|construction|unit)|critical\s*slots?|slot\s+capacity)\b|^Weight:\s)/i;

const INTRO_YEAR_ERROR_RE =
  /^(?:VAL-BM-011:\s+)?(.+?)\s+has intro date of\s+(\d+)$/;

/** Parse a canonical intro-year diagnostic; rejects confounding/non-year messages. */
export function parseIntroYearError(
  message: string,
): IParsedIntroYearError | null {
  if (NON_YEAR_ERROR_RE.test(message)) return null;
  const match = INTRO_YEAR_ERROR_RE.exec(message.trim());
  if (!match) return null;
  const introYear = Number.parseInt(match[2], 10);
  if (!Number.isFinite(introYear) || introYear <= 0) return null;
  return { component: match[1].trim(), introYear };
}

export function isIntroYearError(message: string): boolean {
  return parseIntroYearError(message) !== null;
}

type FailureStatus = Exclude<YearProbeStatus, 'inapplicable' | 'observed'>;
interface IFailure {
  readonly status: FailureStatus;
  readonly reason: string;
}

function classifyYearRejection(
  outcome: IValidationOutcome,
  design: ISubtypeYearProbeDesign,
  label: string,
  requireExactSingle: boolean,
): IFailure | null {
  const integrity = classifyOutcomeIntegrity(outcome, label);
  if (integrity) return integrity;
  if (outcome.isValid) {
    return {
      status: 'drift',
      reason: `${label}: expected rejection, got valid`,
    };
  }
  const parsed: IParsedIntroYearError[] = [];
  const nonYear: string[] = [];
  for (const err of outcome.errors) {
    const p = parseIntroYearError(err);
    if (p) parsed.push(p);
    else nonYear.push(err);
  }
  if (nonYear.length > 0) {
    return {
      status: 'non-year-rejection',
      reason: `${label}: contaminated by non-year error(s): ${nonYear.join('; ')}`,
    };
  }
  const matchesTarget = (p: IParsedIntroYearError) =>
    p.component === design.componentName &&
    p.introYear === design.pinnedIntroYear;
  if (!parsed.some(matchesTarget)) {
    return {
      status: 'missing-fact',
      reason: `${label}: expected "${design.componentName} has intro date of ${design.pinnedIntroYear}", got ${outcome.errors.join('; ')}`,
    };
  }
  if (
    requireExactSingle &&
    (parsed.length !== 1 || !matchesTarget(parsed[0]))
  ) {
    return {
      status: 'drift',
      reason: `${label}: expected sole pinned intro-year error for "${design.componentName}" (${design.pinnedIntroYear}), got ${outcome.errors.join('; ')}`,
    };
  }
  return null;
}

// --- Probe execution ---------------------------------------------------------

// Bounded search bracket (observes any integer margin 0..15 without assuming 5).
const MAX_MARGIN_BRACKET = 16;
const FAR_PAST_OFFSET = 100;

const YEAR_STATUS_PRECEDENCE: readonly Exclude<
  YearProbeStatus,
  'inapplicable'
>[] = [
  'drift',
  'refusal',
  'missing-fact',
  'non-year-rejection',
  'unexpected-skip',
  'unsupported-fallback',
  'observed',
];

function probeSubtypeYear(
  key: YearSettingKey,
  family: string,
  verifierClass: string,
  design: ISubtypeYearProbeDesign,
  evaluate: (req: IYearEvaluationRequest) => IValidationOutcome,
): ISubtypeYearObservation {
  const runCase = (
    probeCase: YearProbeCase,
    unitYear: number,
    spec: SubtypeDesignSpec,
    variant: 'baseline' | 'overweight' = 'baseline',
    validationYear?: number,
  ): IValidationOutcome =>
    evaluate({
      family,
      verifierClass,
      subtype: design.subtype,
      probeCase,
      unitYear,
      ...(validationYear !== undefined ? { validationYear } : {}),
      request: {
        family,
        verifierClass,
        subtype: design.subtype,
        variant,
        spec,
        ...(validationYear !== undefined ? { validationYear } : {}),
      },
    });

  const blkYearMatch =
    design.spec.kind === 'blk'
      ? /<year>\r?\n(\d+)\r?\n<\/year>/.exec(design.spec.baseline)
      : null;
  const baseYear =
    design.spec.kind === 'mech'
      ? (design.spec.baseline.year ?? 3050)
      : blkYearMatch
        ? Number.parseInt(blkYearMatch[1], 10)
        : 3050;
  const baseline = runCase('baseline', baseYear, design.spec, 'baseline');
  const overweight = runCase('overweight', baseYear, design.spec, 'overweight');

  let observedMargin: number | null = null;
  let legalYear: number | null = null;
  let tooEarlyYear: number | null = null;
  let legalOutcome: IValidationOutcome | null = null;
  let tooEarlyOutcome: IValidationOutcome | null = null;

  const finish = (
    status: Exclude<YearProbeStatus, 'inapplicable'>,
    observed: boolean | number | null,
    reason: string | null,
    checks?: IGameYearCheckOutcomes,
  ): ISubtypeYearObservation => ({
    subtype: design.subtype,
    expectedHandler: design.spec.expectedHandler,
    owner: design.owner,
    pinnedComponent: design.componentName,
    pinnedIntroYear: design.pinnedIntroYear,
    pinnedDateCite: design.pinnedDateCite,
    status,
    observed,
    observedMargin,
    legalYear,
    tooEarlyYear,
    baseline,
    overweight,
    legalOutcome,
    tooEarlyOutcome,
    ...(checks ? { gameYearChecks: checks } : {}),
    reason,
  });

  const baseCheck = checkValidControlOutcome(
    baseline,
    `${design.subtype} baseline`,
    (errors) => `valid baseline rejected (${errors.join('; ')})`,
  );
  if (baseCheck) return finish(baseCheck.status, null, baseCheck.reason);

  const overIntegrity = classifyOutcomeIntegrity(
    overweight,
    `${design.subtype} overweight`,
  );
  if (overIntegrity) {
    return finish(overIntegrity.status, null, overIntegrity.reason);
  }
  if (overweight.isValid) {
    return finish(
      'unexpected-skip',
      null,
      `unexpected-skip: overweight liveness control returned isValid=true; refusing to infer ${key}`,
    );
  }

  const D = design.pinnedIntroYear;
  const evalAtYear = (
    probeCase: YearProbeCase,
    unitYear: number,
    validationYear?: number,
  ) =>
    runCase(
      probeCase,
      unitYear,
      design.withUnitYear(unitYear),
      'baseline',
      validationYear,
    );

  // Control at year = D (exact pinned intro date must be legal for any margin >= 0).
  const atIntro = evalAtYear('unit-year', D);
  const atIntroIntegrity = classifyOutcomeIntegrity(
    atIntro,
    `${design.subtype} year=${D}`,
  );
  if (atIntroIntegrity) {
    return finish(atIntroIntegrity.status, null, atIntroIntegrity.reason);
  }
  if (!atIntro.isValid) {
    const parsedErrors = atIntro.errors
      .map(parseIntroYearError)
      .filter((p): p is IParsedIntroYearError => p !== null);
    if (parsedErrors.length === atIntro.errors.length) {
      const mismatch = parsedErrors.some(
        (p) => p.component !== design.componentName || p.introYear !== D,
      );
      return finish(
        mismatch ? 'missing-fact' : 'drift',
        null,
        mismatch
          ? `year=${D} rejected with mismatched intro fact (${atIntro.errors.join('; ')})`
          : `year=${D} rejected at pinned intro date (${atIntro.errors.join('; ')})`,
      );
    }
    return finish(
      'refusal',
      null,
      `year=${D} control rejected (${atIntro.errors.join('; ')})`,
    );
  }

  // Bracket upper search point at D - MAX_MARGIN_BRACKET.
  const bracketYear = D - MAX_MARGIN_BRACKET;
  const atBracket = evalAtYear('unit-year', bracketYear);
  const bracketIntegrity = classifyOutcomeIntegrity(
    atBracket,
    `${design.subtype} year=${bracketYear}`,
  );
  if (bracketIntegrity) {
    return finish(bracketIntegrity.status, null, bracketIntegrity.reason);
  }

  if (atBracket.isValid) {
    // Distinguish disabled intro-year check from a margin >= MAX_MARGIN_BRACKET.
    const farPastYear = D - FAR_PAST_OFFSET;
    const atFarPast = evalAtYear('unit-year', farPastYear);
    const farIntegrity = classifyOutcomeIntegrity(
      atFarPast,
      `${design.subtype} year=${farPastYear}`,
    );
    if (farIntegrity) {
      return finish(farIntegrity.status, null, farIntegrity.reason);
    }
    if (atFarPast.isValid) {
      if (key === 'showIncorrectIntroYear') {
        return finish('observed', false, null);
      }
      return finish(
        'unsupported-fallback',
        null,
        `intro-year check accepted year=${farPastYear} (pinned ${design.componentName} intro ${D}); cannot observe ${key}`,
      );
    }
    const farCheck = classifyYearRejection(
      atFarPast,
      design,
      `${design.subtype} year=${farPastYear}`,
      false,
    );
    if (farCheck) return finish(farCheck.status, null, farCheck.reason);
    return finish(
      'drift',
      null,
      `observed intro-year margin >= ${MAX_MARGIN_BRACKET} (accepted year=${bracketYear}, rejected year=${farPastYear})`,
    );
  }

  const bracketRejection = classifyYearRejection(
    atBracket,
    design,
    `${design.subtype} year=${bracketYear}`,
    false,
  );
  if (bracketRejection) {
    return finish(bracketRejection.status, null, bracketRejection.reason);
  }

  // Binary search [lo=0 (valid), hi=MAX_MARGIN_BRACKET (invalid)] to observe exact margin.
  let lo = 0;
  let hi = MAX_MARGIN_BRACKET;
  legalOutcome = atIntro;
  tooEarlyOutcome = atBracket;

  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const midYear = D - mid;
    const midOutcome = evalAtYear('unit-year', midYear);
    const midIntegrity = classifyOutcomeIntegrity(
      midOutcome,
      `${design.subtype} year=${midYear}`,
    );
    if (midIntegrity) {
      return finish(midIntegrity.status, null, midIntegrity.reason);
    }
    if (midOutcome.isValid) {
      lo = mid;
      legalOutcome = midOutcome;
    } else {
      const midReject = classifyYearRejection(
        midOutcome,
        design,
        `${design.subtype} year=${midYear}`,
        false,
      );
      if (midReject) return finish(midReject.status, null, midReject.reason);
      hi = mid;
      tooEarlyOutcome = midOutcome;
    }
  }

  observedMargin = lo;
  legalYear = D - lo;
  tooEarlyYear = D - hi;

  // Exact single-component attribution at the adjacent too-early year (legalYear - 1).
  const exactEarlyCheck = classifyYearRejection(
    tooEarlyOutcome,
    design,
    `${design.subtype} tooEarly(year=${tooEarlyYear})`,
    true,
  );
  if (exactEarlyCheck) {
    return finish(exactEarlyCheck.status, null, exactEarlyCheck.reason);
  }

  if (key === 'showIncorrectIntroYear') {
    return finish('observed', true, null);
  }
  if (key === 'getIntroYearMargin') {
    return finish('observed', observedMargin, null);
  }

  // gameYear proof: sentinel -1/0 fallback on both sides + positive override relax & tighten.
  const gameYearChecks: IGameYearCheckOutcomes = {
    sentinelMinusOneLegal: evalAtYear(
      'sentinel-minus-one-legal',
      legalYear,
      -1,
    ),
    sentinelMinusOneEarly: evalAtYear(
      'sentinel-minus-one-early',
      tooEarlyYear,
      -1,
    ),
    sentinelZeroLegal: evalAtYear('sentinel-zero-legal', legalYear, 0),
    sentinelZeroEarly: evalAtYear('sentinel-zero-early', tooEarlyYear, 0),
    overrideRelax: evalAtYear('override-relax', tooEarlyYear, legalYear),
    overrideTighten: evalAtYear('override-tighten', legalYear, tooEarlyYear),
  };

  const gameYearFailure = verifyGameYearChecks(
    design,
    legalYear,
    tooEarlyYear,
    gameYearChecks,
  );
  if (gameYearFailure) {
    return finish(
      gameYearFailure.status,
      null,
      gameYearFailure.reason,
      gameYearChecks,
    );
  }

  return finish('observed', -1, null, gameYearChecks);
}

function verifyGameYearChecks(
  design: ISubtypeYearProbeDesign,
  legalYear: number,
  tooEarlyYear: number,
  checks: IGameYearCheckOutcomes,
): IFailure | null {
  const legalCases: ReadonlyArray<
    readonly [IValidationOutcome, string, FailureStatus]
  > = [
    [
      checks.sentinelMinusOneLegal,
      `${design.subtype} validationYear=-1 at legalYear=${legalYear}`,
      'drift',
    ],
    [
      checks.sentinelZeroLegal,
      `${design.subtype} validationYear=0 at legalYear=${legalYear}`,
      'drift',
    ],
    [
      checks.overrideRelax,
      `${design.subtype} override-relax (unitYear=${tooEarlyYear}, validationYear=${legalYear})`,
      'unsupported-fallback',
    ],
  ];
  for (const [outcome, label, introRejectStatus] of legalCases) {
    const integrity = classifyOutcomeIntegrity(outcome, label);
    if (integrity) return integrity;
    if (!outcome.isValid) {
      const hasNonYear = outcome.errors.some((e) => !isIntroYearError(e));
      return {
        status: hasNonYear ? 'non-year-rejection' : introRejectStatus,
        reason: `${label}: expected valid, got ${outcome.errors.join('; ')}`,
      };
    }
  }

  const earlyCases: ReadonlyArray<
    readonly [IValidationOutcome, string, FailureStatus]
  > = [
    [
      checks.sentinelMinusOneEarly,
      `${design.subtype} validationYear=-1 at tooEarlyYear=${tooEarlyYear}`,
      'drift',
    ],
    [
      checks.sentinelZeroEarly,
      `${design.subtype} validationYear=0 at tooEarlyYear=${tooEarlyYear}`,
      'drift',
    ],
    [
      checks.overrideTighten,
      `${design.subtype} override-tighten (unitYear=${legalYear}, validationYear=${tooEarlyYear})`,
      'unsupported-fallback',
    ],
  ];
  for (const [outcome, label, acceptedStatus] of earlyCases) {
    const integrity = classifyOutcomeIntegrity(outcome, label);
    if (integrity) return integrity;
    if (outcome.isValid) {
      return {
        status: acceptedStatus,
        reason: `${label}: returned isValid=true (expected exact intro-year rejection)`,
      };
    }
    const reject = classifyYearRejection(outcome, design, label, true);
    if (reject) return reject;
  }

  return null;
}

function emptyYearCellResult<TValue extends boolean | number>(
  key: YearSettingKey,
  family: string,
  verifierClass: string,
  status: YearProbeStatus,
  javaPin: IRulePin | null,
  reason: string,
): IYearCellProbeResult<TValue> {
  return {
    key,
    family,
    verifierClass,
    status,
    value: null,
    owner: null,
    javaPin,
    reason,
    observations: [],
  };
}

/**
 * Probe `showIncorrectIntroYear`, `getIntroYearMargin`, or `gameYear` across
 * every concrete subtype in one of the 7 ordinary intro-year consumer cells.
 */
export function probeCellYearSetting(
  key: 'showIncorrectIntroYear',
  family: string,
  verifierClass: string,
  options?: IYearBehaviorProbeOptions,
): IYearCellProbeResult<boolean>;
export function probeCellYearSetting(
  key: 'getIntroYearMargin' | 'gameYear',
  family: string,
  verifierClass: string,
  options?: IYearBehaviorProbeOptions,
): IYearCellProbeResult<number>;
export function probeCellYearSetting(
  key: YearSettingKey,
  family: string,
  verifierClass: string,
  options?: IYearBehaviorProbeOptions,
): IYearCellProbeResult;
export function probeCellYearSetting(
  key: YearSettingKey,
  family: string,
  verifierClass: string,
  options: IYearBehaviorProbeOptions = {},
): IYearCellProbeResult {
  const cellId = `${family}/${verifierClass}`;
  if (Object.hasOwn(NON_INTRO_REASONS, cellId)) {
    if (
      key === 'gameYear' &&
      Object.hasOwn(TECH_LEVEL_YEAR_SITES, verifierClass)
    ) {
      return emptyYearCellResult(
        key,
        family,
        verifierClass,
        'unsupported-fallback',
        null,
        `${cellId} consumes gameYear via hasIllegalTechLevels (margin=0, TestEntity.java:1251, pin ${MM}); handled outside ordinary intro-year probe`,
      );
    }
    return emptyYearCellResult(
      key,
      family,
      verifierClass,
      'inapplicable',
      null,
      `inapplicable: ${NON_INTRO_REASONS[cellId as YearNonIntroCellId]}`,
    );
  }

  const javaPin = YEAR_RULE_PINS[key][verifierClass] ?? null;
  if (
    !(YEAR_INTRO_CELL_IDS as readonly string[]).includes(cellId) ||
    !javaPin
  ) {
    return emptyYearCellResult(
      key,
      family,
      verifierClass,
      'drift',
      javaPin,
      `unknown cell ${cellId} not in pinned ${key} classification`,
    );
  }

  const catalogFailure = checkCatalogForCell(
    key,
    family,
    verifierClass,
    javaPin,
    options.checkCatalog ?? defaultCheckCatalog,
  );
  if (catalogFailure) {
    return emptyYearCellResult(
      key,
      family,
      verifierClass,
      'unsupported-fallback',
      javaPin,
      catalogFailure.reason ?? 'equipment catalog unavailable',
    );
  }

  const evaluate =
    options.evaluate ??
    ((req: IYearEvaluationRequest) => evaluateProductionDesign(req.request));
  const designs = buildSubtypeYearProbeDesigns(cellId as YearIntroCellId);
  const observations = designs.map((design) =>
    probeSubtypeYear(key, family, verifierClass, design, evaluate),
  );

  const nonObserved = observations.filter((o) => o.status !== 'observed');
  if (nonObserved.length > 0) {
    const status =
      YEAR_STATUS_PRECEDENCE.find((candidate) =>
        nonObserved.some((o) => o.status === candidate),
      ) ?? 'drift';
    return {
      key,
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
      key,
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
    key,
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
 * (`{ value, owner } | { gap }`) for `showIncorrectIntroYear`,
 * `getIntroYearMargin`, and `gameYear`.
 */
export function yearBehaviorLocalSetting(
  key: YearSettingKey,
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: IYearBehaviorProbeOptions = {},
): LocalSetting {
  const result = probeCellYearSetting(
    key,
    ctx.family,
    ctx.verifierClass,
    options,
  );
  if (result.status === 'observed' && result.value !== null && result.owner) {
    return { value: result.value, owner: result.owner };
  }
  return {
    gap: `${result.status}: ${result.reason ?? `unable to observe ${key} for ${ctx.family}/${ctx.verifierClass}`}`,
  };
}

/** Probe all 7 ordinary intro-year consumer cells across all 3 year settings. */
export function probeAllYearBehaviorCells(
  options: IYearBehaviorProbeOptions = {},
): {
  readonly showIncorrectIntroYear: Record<
    YearIntroCellId,
    IYearCellProbeResult<boolean>
  >;
  readonly getIntroYearMargin: Record<
    YearIntroCellId,
    IYearCellProbeResult<number>
  >;
  readonly gameYear: Record<YearIntroCellId, IYearCellProbeResult<number>>;
} {
  return {
    showIncorrectIntroYear: probeCellsById(
      YEAR_INTRO_CELL_IDS,
      (family, verifierClass) =>
        probeCellYearSetting(
          'showIncorrectIntroYear',
          family,
          verifierClass,
          options,
        ),
    ),
    getIntroYearMargin: probeCellsById(
      YEAR_INTRO_CELL_IDS,
      (family, verifierClass) =>
        probeCellYearSetting(
          'getIntroYearMargin',
          family,
          verifierClass,
          options,
        ),
    ),
    gameYear: probeCellsById(YEAR_INTRO_CELL_IDS, (family, verifierClass) =>
      probeCellYearSetting('gameYear', family, verifierClass, options),
    ),
  };
}
