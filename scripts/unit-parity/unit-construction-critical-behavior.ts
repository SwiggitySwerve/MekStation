/**
 * Real production validator behavioral probes for `showCorrectCritical` across
 * all 3 actual MegaMek consumer cells (3 verifier classes, 4 concrete subtypes:
 * `BattleMech`, `AeroSpaceFighter`, `ConvFighter`, `BattleArmor`).
 *
 * Reuses independent synthetic baselines from `CELL_DESIGN_SPECS`
 * (`scripts/unit-parity/unit-construction-behavior-designs.ts`), delegates catalog
 * readiness and production validator execution to `defaultCheckCatalog()` and
 * `evaluateProductionDesign()` (`scripts/unit-parity/unit-construction-behavior.ts`), and
 * shares the 4-variant boundary probe runner in
 * `scripts/unit-parity/unit-construction-behavior-boundary.ts`.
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
  type IRulePin,
  type IValidationOutcome,
} from './unit-construction-behavior';
import {
  buildSubtypeBoundaryProbeDesigns,
  probeBoundaryCell,
  type BoundaryProbeVariant,
  type IBoundaryBehaviorProbeOptions,
  type IBoundaryEvaluationRequest,
  type IBoundaryProbeConfig,
  type ISubtypeBoundaryProbeDesign,
  type ISubtypeBoundarySpecBuilder,
} from './unit-construction-behavior-boundary';
import {
  probeCellsById,
  replaceBlkTag,
  toBehaviorLocalSetting,
  type ICellProbeResult,
} from './unit-construction-behavior-core';
import { CELL_DESIGN_SPECS } from './unit-construction-behavior-designs';

export const CRITICAL_CONSUMER_CELL_IDS = [
  'aerospace/TestAero',
  'battlearmor/TestBattleArmor',
  'battlemechs/TestMek',
] as const;

export type CriticalConsumerCellId =
  (typeof CRITICAL_CONSUMER_CELL_IDS)[number];

export const CRITICAL_NON_CONSUMER_CELL_IDS = [
  'aerospace/TestSmallCraft',
  'aerospace/TestSupportVehicle',
  'capital/TestAdvancedAerospace',
  'capital/TestSmallCraft',
  'infantry/TestInfantry',
  'protomeks/TestProtoMek',
  'vehicles/TestSupportVehicle',
  'vehicles/TestTank',
] as const;

export type CriticalNonConsumerCellId =
  (typeof CRITICAL_NON_CONSUMER_CELL_IDS)[number];

const MM = BEHAVIOR_GOAL_PINS.megamek;

/**
 * Exact `showCorrectCritical` call sites and XML/default sources verified
 * against local `goalPins.megamek` (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const CRITICAL_RULE_PINS: Readonly<Record<string, IRulePin>> = {
  TestMek: {
    megamekCommit: MM,
    site: 'TestMek.java:760 -> TestMek.java:536-572 (TestEntity.java:271-273)',
    xmlSite: 'TestXMLOption.java:76-77,188-190; UnitVerifierOptions.xml:58-60',
  },
  TestAero: {
    megamekCommit: MM,
    site: 'TestAero.java:822 -> TestAero.java:668-757,209-248 (TestEntity.java:271-273)',
    xmlSite: 'TestXMLOption.java:76-77,188-190; EntityVerifier.java:88-89',
  },
  TestBattleArmor: {
    megamekCommit: MM,
    site: 'TestBattleArmor.java:1081 -> TestBattleArmor.java:662-929 (TestEntity.java:271-273)',
    xmlSite: 'TestXMLOption.java:76-77,188-190; EntityVerifier.java:91-92',
  },
};

const NON_CONSUMER_REASONS: Readonly<
  Record<CriticalNonConsumerCellId, string>
> = {
  'aerospace/TestSmallCraft':
    'TestSmallCraft.java:583 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
  'aerospace/TestSupportVehicle':
    'TestSupportVehicle.java:1229 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
  'capital/TestAdvancedAerospace':
    'TestAdvancedAerospace.java:686 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
  'capital/TestSmallCraft':
    'TestSmallCraft.java:583 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
  'infantry/TestInfantry':
    'TestInfantry.java:176-205 (pin 48fcb2f64) never calls showCorrectCritical() or correctCriticalSlots()',
  'protomeks/TestProtoMek':
    'TestProtoMek.java:249-283 (pin 48fcb2f64) never calls showCorrectCritical() or correctCriticalSlots()',
  'vehicles/TestSupportVehicle':
    'TestSupportVehicle.java:1229 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
  'vehicles/TestTank':
    'TestTank.java:432 (pin 48fcb2f64) calls correctCriticalSlots(buff) unconditionally without checking showCorrectCritical()',
};

export type CriticalProbeStatus =
  | BehaviorProbeStatus
  | 'non-critical-rejection';

export type CriticalProbeVariant = BoundaryProbeVariant;

export type ICriticalEvaluationRequest = IBoundaryEvaluationRequest;

export type ICriticalBehaviorProbeOptions = IBoundaryBehaviorProbeOptions;

export type ISubtypeCriticalProbeDesign = ISubtypeBoundaryProbeDesign;

export interface ISubtypeCriticalObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly status: Exclude<CriticalProbeStatus, 'inapplicable'>;
  readonly observed: boolean | null;
  readonly baseline: IValidationOutcome;
  readonly atLimit: IValidationOutcome;
  readonly overweight: IValidationOutcome;
  readonly overLimit: IValidationOutcome;
  readonly criticalErrors: readonly string[];
  readonly nonCriticalErrors: readonly string[];
  readonly mutation: string;
  readonly reason: string | null;
}

export type ICriticalBehaviorCellResult = ICellProbeResult<
  'showCorrectCritical',
  CriticalProbeStatus,
  ISubtypeCriticalObservation
>;

// --- BLK & Mech mutation builders (strictly derived from CELL_DESIGN_SPECS) --

const AEROSPACE_CRITICAL_OWNER = (handler: string): string =>
  `packages/engine/src/services/units/handlers/${handler}.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts assessAerospaceSource -> packages/engine/src/utils/construction/aerospace/sourceCritical.ts aerospaceSourceCriticalErrors`;

const SUBTYPE_CRITICAL_BUILDERS: Readonly<
  Record<string, ISubtypeBoundarySpecBuilder>
> = {
  BattleMech: {
    owner:
      'packages/engine/src/services/validation/UnitValidationOrchestrator.ts validateUnit -> packages/engine/src/services/validation/rules/universal/CriticalSlotOverflowValidation.ts (VAL-UNIV-015) via packages/engine/src/utils/validation/slotValidationUtils.ts & packages/engine/src/utils/construction/slotOperations/placement.ts',
    mutation:
      'Left Torso 13/12 critical slots (13x small-laser vs 12x atLimit; exact 50.0 t <= 50.0 t)',
    build: (spec) => {
      if (spec.kind !== 'mech') {
        throw new Error('BattleMech critical probe requires mech spec');
      }
      const rtAndRaWeapons = (spec.baseline.equipment ?? []).filter(
        (item) => item.location === 'RT' || item.location === 'RA',
      );
      const ltAtLimit = Array.from({ length: 12 }, (_, slot) => ({
        id: 'small-laser',
        location: 'LT',
        slots: [slot],
      }));
      const atLimit: IRawSerializedUnit = {
        ...spec.baseline,
        equipment: [...rtAndRaWeapons, ...ltAtLimit],
      };
      const overLimit: IRawSerializedUnit = {
        ...spec.baseline,
        equipment: [
          ...rtAndRaWeapons,
          ...ltAtLimit,
          { id: 'small-laser', location: 'LT', slots: [12] },
        ],
      };
      return { atLimit, overLimit };
    },
  },
  AeroSpaceFighter: {
    owner: AEROSPACE_CRITICAL_OWNER('AerospaceUnitHandler'),
    mutation:
      'Nose arc 6 > 5 weapon slots (6x ISSmallLaser vs 5x atLimit; 26.5 t <= 50.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('AeroSpaceFighter critical probe requires blk spec');
      }
      return {
        atLimit: replaceBlkTag(
          spec.baseline,
          'Nose Equipment',
          Array.from({ length: 5 }, () => 'ISSmallLaser'),
          'critical',
        ),
        overLimit: replaceBlkTag(
          spec.baseline,
          'Nose Equipment',
          Array.from({ length: 6 }, () => 'ISSmallLaser'),
          'critical',
        ),
      };
    },
  },
  ConvFighter: {
    owner: AEROSPACE_CRITICAL_OWNER('ConventionalFighterUnitHandler'),
    mutation:
      'Nose arc 6 > 5 weapon slots (6x ISSmallLaser vs 5x atLimit; fuel 2000 -> 400, <= 30.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('ConvFighter critical probe requires blk spec');
      }
      const headroom = replaceBlkTag(
        spec.baseline,
        'fuel',
        ['400'],
        'critical',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'Nose Equipment',
          Array.from({ length: 5 }, () => 'ISSmallLaser'),
          'critical',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'Nose Equipment',
          Array.from({ length: 6 }, () => 'ISSmallLaser'),
          'critical',
        ),
      };
    },
  },
  BattleArmor: {
    owner:
      'packages/engine/src/services/units/handlers/BattleArmorUnitHandler.ts validate -> packages/engine/src/utils/construction/battlearmor/validation.ts validateBattleArmorSource -> packages/engine/src/utils/construction/battlearmor/sourceCritical.ts validateBattleArmorUnitCriticals',
    mutation:
      'Right Arm 4/3 critical slots (ISBAHeavyRecoillessRifle:RA + BASearchlight:RA vs 3/3 atLimit; armor 7 -> 6, 955 kg <= 1000 kg/trooper)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('BattleArmor critical probe requires blk spec');
      }
      const headroom = replaceBlkTag(spec.baseline, 'armor', ['6'], 'critical');
      return {
        atLimit: headroom,
        overLimit: replaceBlkTag(
          headroom,
          'Squad Equipment',
          ['ISBAHeavyRecoillessRifle:RA', 'BASearchlight:RA'],
          'critical',
        ),
      };
    },
  },
};

/**
 * Derive each concrete subtype's `atLimit` and `overLimit` critical-slot probe
 * designs directly from `CELL_DESIGN_SPECS[cellId]`.
 */
export function buildSubtypeCriticalProbeDesigns(
  cellId: CriticalConsumerCellId,
): readonly ISubtypeCriticalProbeDesign[] {
  return buildSubtypeBoundaryProbeDesigns(
    cellId,
    CELL_DESIGN_SPECS,
    SUBTYPE_CRITICAL_BUILDERS,
    'critical',
  );
}

// --- Critical-slot-only error attribution ------------------------------------

const NON_CRITICAL_ERROR_RE =
  /(?:\b(?:overweight|weight\s+overflow|underweight|VAL-UNIV-014|VAL-UNIV-016|VAL-BM-00[1-9]|VAL-BM-01[0-3]|VAL-BA-ARMOR|VAL-BA-SQUAD|VAL-BA-MP|VAL-BA-MOVE-TYPE|failed\s+equipment|equipment\s+that\s+failed\s+to\s+load|unresolved\s+equipment|unknown\s+equipment|unrecognized\s+equipment|not\s+found\s+in|failed\s+to\s+load|unsupported\s+(?:aerospace|construction|unit)|intro(?:duction)?\s*(?:year|date)|total\s+armor|armor\s+per\s+trooper|more\s+armor\s+allocated|crew|officers?|quarters|heat\s*sinks?|gyro|cockpit|squad\s*size|safe\s+thrust)\b|^Weight:\s|exceeds\s+(?:maximum\s+)?(?:unit\s+|design\s+|trooper\s+)?(?:weight|mass))/i;

const CRITICAL_SLOT_ERROR_RE =
  /(?:\bVAL-UNIV-015\b|critical\s*slots?|criticalSlots|\bslot\s+capacity\b|\bslot\s+overflow\b|\binvalid\s+slot\b|\boverlap(?:s)?\b.*\bslot\b|\bcontiguous\s+slots?\b|\bdistinct\s+critical\s+slots?\b|\bneeds\s+a\s+location\b|\bUnallocated\s+Equipment\b|can\s+only\s+fit\s+\d+\s+weapons|\banti-(?:mek|personnel)\s+weapons,\s+but\s+only\b|\bshots\s+per\s+slot\b)/i;

/**
 * True iff a validator diagnostic specifically attributes failure to critical
 * slot allocation, firing-arc weapon slot capacity, or unallocated equipment
 * (never overweight, unsupported mass/family, failed equipment, armor limits,
 * intro dates, or other unrelated rules).
 */
export function isCriticalSlotError(message: string): boolean {
  if (NON_CRITICAL_ERROR_RE.test(message)) return false;
  return CRITICAL_SLOT_ERROR_RE.test(message);
}

const CRITICAL_PROBE_CONFIG: IBoundaryProbeConfig<
  'showCorrectCritical',
  'non-critical-rejection',
  ISubtypeCriticalObservation
> = {
  key: 'showCorrectCritical',
  consumerCellIds: CRITICAL_CONSUMER_CELL_IDS,
  nonConsumerReasons: NON_CONSUMER_REASONS,
  rulePins: CRITICAL_RULE_PINS,
  cellSpecs: CELL_DESIGN_SPECS,
  builders: SUBTYPE_CRITICAL_BUILDERS,
  probeName: 'critical',
  errorLabel: 'a critical-slot',
  nonMatchStatus: 'non-critical-rejection',
  nonMatchLabel: 'non-critical',
  isSpecificError: isCriticalSlotError,
  defaultCheckCatalog,
  evaluateProductionDesign,
  toObservation: (base, criticalErrors, nonCriticalErrors) => ({
    ...base,
    criticalErrors,
    nonCriticalErrors,
  }),
};

/**
 * Probe `showCorrectCritical` for `(family, verifierClass)` by running every
 * concrete subtype's real production validator against:
 * - untouched `CELL_DESIGN_SPECS` `baseline` (must pass),
 * - `atLimit` critical-slot-boundary control with same headroom (must pass),
 * - `overweight` liveness control (must fail to prove validation ran), and
 * - mass-legal, catalog-clean `overLimit` critical-slot mutation (+1 slot over limit):
 *   - rejected exclusively by critical-slot errors -> `observed: true`
 *   - rejected by non-critical or mixed errors -> fail closed (`non-critical-rejection`)
 *   - accepted while `overweight` failed -> `observed: false`
 */
export function probeCellShowCorrectCritical(
  family: string,
  verifierClass: string,
  options: ICriticalBehaviorProbeOptions = {},
): ICriticalBehaviorCellResult {
  return probeBoundaryCell(
    CRITICAL_PROBE_CONFIG,
    family,
    verifierClass,
    options,
  );
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for `showCorrectCritical`.
 */
export function criticalBehaviorLocalSetting(
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: ICriticalBehaviorProbeOptions = {},
): LocalSetting {
  return toBehaviorLocalSetting(
    'showCorrectCritical',
    ctx.family,
    ctx.verifierClass,
    probeCellShowCorrectCritical(ctx.family, ctx.verifierClass, options),
  );
}

/** Probe every pinned `showCorrectCritical` consumer cell deterministically. */
export function probeAllCriticalBehaviorCells(
  options: ICriticalBehaviorProbeOptions = {},
): Record<CriticalConsumerCellId, ICriticalBehaviorCellResult> {
  return probeCellsById(CRITICAL_CONSUMER_CELL_IDS, (family, verifierClass) =>
    probeCellShowCorrectCritical(family, verifierClass, options),
  );
}
