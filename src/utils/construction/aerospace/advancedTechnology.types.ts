/**
 * Type contracts for the pure advanced-aerospace technology evaluator
 * (`TestSmallCraft` and `TestAdvancedAerospace` paths through
 * `TestEntity.hasIllegalTechLevels`).
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestEntity.java:1238-1454,1612-1622`
 *   - `TestSmallCraft.java:579,584-588`
 *   - `TestAdvancedAerospace.java:680,687-691`
 *   - `CompositeTechLevel.java:87-139,237-269,576-578,724-738`
 *   - `ITechnology.java:53-55,185-216`
 */

import type { TechBase } from '@/types/enums/TechBase';

import type {
  CompoundTechLevel,
  IUnitTechnologyIdentity,
  SimpleRulesOrdinal,
} from '../unitTechnology';
import type {
  AerospaceCapitalChassisFamily,
  AerospaceSmallCraftChassisFamily,
} from './sourceFamily';

export type AdvancedAerospaceTechFamily =
  | AerospaceSmallCraftChassisFamily
  | AerospaceCapitalChassisFamily;

export type AdvancedAerospaceTechVerifier =
  | 'TestSmallCraft'
  | 'TestAdvancedAerospace';

export type AdvancedAerospaceTechBase = 'IS' | 'CLAN' | 'ALL';

/**
 * Context passed to the typed equipment/ammunition technology dependency
 * mirroring `BLKFile.getEquipmentType` (`BLKFile.java:248-250`) and the
 * per-loader `Clan ` / `IS ` prefix fallback (`BLKSmallCraftFile.java:217-222`,
 * `BLKDropshipFile.java:256-261`, `BLKJumpshipFile.java:276-281`,
 * `BLKWarshipFile.java:312-317`, `BLKSpaceStationFile.java:267-272`).
 */
export interface IAdvancedAerospaceEquipmentTechQuery {
  readonly lookupToken: string;
  readonly rawLine: string;
  readonly location: string;
  readonly isAmmoTokenHint: boolean;
  readonly ammoShots?: number;
  readonly unitTech: {
    readonly chassisTechBase: TechBase;
    readonly isClan: boolean;
    readonly isMixedTech: boolean;
    readonly compoundTechLevel: CompoundTechLevel;
    readonly fallbackPrefix: 'Clan ' | 'IS ';
  };
}

/**
 * Exact pinned-MegaMek `ITechnology` + `EquipmentType` facts consumed by
 * `CompositeTechLevel.addComponent` (`CompositeTechLevel.java:237-269`) and
 * `TestEntity.hasIllegalTechLevels` (`TestEntity.java:1256-1304`).
 */
export interface IAdvancedAerospaceEquipmentTechFact {
  /** Display name (`EquipmentType.getName()`). */
  readonly name: string;
  /** True iff `nextE instanceof AmmoType` (`TestEntity.java:1271`). */
  readonly isAmmo: boolean;
  /** `EquipmentType.getTechBase()` (`IS` | `CLAN` | `ALL`). */
  readonly techBase: AdvancedAerospaceTechBase;
  /** `getIntroductionDate(false, Faction.NONE)` or `DATE_NONE` (`-1`). */
  readonly introIS: number;
  /** `getIntroductionDate(true, Faction.NONE)` or `DATE_NONE` (`-1`). */
  readonly introClan: number;
  /** `findMinimumRulesLevel(false).ordinal()` (`0..4`; `4` = Unofficial / blank). */
  readonly minRulesLevelIS: SimpleRulesOrdinal;
  /** `findMinimumRulesLevel(true).ordinal()` (`0..4`; `4` = Unofficial / blank). */
  readonly minRulesLevelClan: SimpleRulesOrdinal;
  /** `findMinimumRulesLevel().ordinal()` (`0..4`; universe-wide, used for mixed tech). */
  readonly minRulesLevelAny: SimpleRulesOrdinal;
  /** `Entity.isIgnoredForTechLevel(mounted)` (`TestEntity.java:1258`, `Entity.java:1726`). */
  readonly ignoredForTechLevel?: boolean;
  /** `Mounted.isArmored()` (`Entity.java:1731,5100`; folds `Entity.TA_ARMORED_COMPONENT`). */
  readonly isArmored?: boolean;
}

export type EquipmentTechFactResolution =
  | {
      readonly status: 'resolved';
      readonly fact: IAdvancedAerospaceEquipmentTechFact;
    }
  | {
      readonly status: 'unavailable';
      readonly reason?: string;
    }
  | {
      readonly status: 'failed-equipment';
      readonly reason?: string;
    };

/**
 * Typed dependency supplying verified `ITechnology` facts for mounted
 * equipment/ammunition tokens. Returning `unavailable` keeps the evaluator
 * fail-closed with explicit coverage diagnostics instead of guessing from
 * drifted catalog metadata.
 */
export type AdvancedAerospaceEquipmentTechResolver = (
  query: IAdvancedAerospaceEquipmentTechQuery,
) => EquipmentTechFactResolution;

export interface IAdvancedAerospaceTechOptions {
  /**
   * MegaMek `TestEntity.gameYear` (`TestEntity.java:90,301-314,1613`).
   * Finite non-positive values (`-1`, `0`, etc.) and `undefined` fall back
   * to the unit's `<year>`. Positive finite values override `baseYear`.
   */
  readonly validationYear?: number;
  /**
   * Optional explicit `ammoTechLvl` (`TestEntity.java:1238,1249`).
   * Defaults to the unit's compound tech level (`TestEntity.java:1235`).
   */
  readonly ammoTechLevel?: CompoundTechLevel;
  /**
   * Typed dependency for mounted equipment/ammunition `ITechnology` facts.
   * When omitted, units with zero mounts still evaluate completely; units
   * with mounted equipment return a safe `partial` result with coverage
   * diagnostics identifying the exact missing tokens.
   */
  readonly resolveEquipmentTech?: AdvancedAerospaceEquipmentTechResolver;
  /** Trusted short names from the official unit list, independent of BLK input.
   * MekFileParser.java:167-180,210-215,817 (48fcb2f64). */
  readonly canonUnitNames?: ReadonlySet<string>;
}

export type AdvancedAerospaceTechViolationKind =
  | 'ammo'
  | 'equipment'
  | 'cockpit'
  | 'engine'
  | 'armor';

export type AdvancedAerospaceTechViolationReason =
  | 'rules-level'
  | 'tech-base'
  | 'rules-level-and-tech-base';

export interface IAdvancedAerospaceTechViolation {
  readonly kind: AdvancedAerospaceTechViolationKind;
  readonly componentName: string;
  readonly location?: string;
  readonly reason: AdvancedAerospaceTechViolationReason;
  readonly componentRulesLevel: SimpleRulesOrdinal;
  readonly allowedRulesLevel: SimpleRulesOrdinal;
  readonly message: string;
}

export interface IUnavailableEquipmentTechDiagnostic {
  readonly lookupToken: string;
  readonly rawLine: string;
  readonly location: string;
  readonly reason: string;
}

export interface IAdvancedAerospaceTechCoverage {
  readonly totalMountCount: number;
  readonly resolvedMountCount: number;
  readonly failedEquipmentCount: number;
  readonly unavailableMounts: readonly IUnavailableEquipmentTechDiagnostic[];
  /**
   * Whether Stage 1 (`TestEntity.java:1251`) is already provably bypassed by
   * known lower bounds (`eTechLevel < lowerBoundMinRL` or
   * `!isIntroducedByValidationYear(lowerBoundEarliest, validationYears, 0)`),
   * or remains indeterminate because unknown mounts could raise `earliest` or
   * `eRulesLevel`.
   */
  readonly fastPathStatus: 'bypassed-confirmed' | 'indeterminate';
  /** Concrete description of the missing dependency needed for full proof. */
  readonly remainingNeed: string;
}

export interface IAdvancedAerospaceTechEvaluatedBase {
  readonly family: AdvancedAerospaceTechFamily;
  readonly verifier: AdvancedAerospaceTechVerifier;
  readonly technology: IUnitTechnologyIdentity;
  readonly unitCompoundTechLevel: CompoundTechLevel;
  readonly unitTechLevelOrdinal: SimpleRulesOrdinal;
  readonly ammoTechLevel: CompoundTechLevel;
  readonly ammoRulesLevelOrdinal: SimpleRulesOrdinal;
  /**
   * Exact `entity.findMinimumRulesLevel().ordinal()` when status is
   * `valid` or `invalid`; proven lower bound when status is `partial`.
   */
  readonly minimumRulesLevelOrdinal: SimpleRulesOrdinal;
  /**
   * Exact `entity.getEarliestTechDate()` when status is `valid` or `invalid`;
   * proven lower bound when status is `partial`.
   */
  readonly earliestTechDate: number;
  readonly validationYears: readonly number[];
  readonly usedOriginalBuildYear: boolean;
  /**
   * True iff `quirks` contains `illegal_design` (`TestSmallCraft.java:584`,
   * `TestAdvancedAerospace.java:687`).
   */
  readonly exemptedByIllegalDesignQuirk: boolean;
  /** Recognized reason, nonnegative MUL id and verified canon name
   * (Entity.java:19205-19210). */
  readonly exemptedByCanonBuild: boolean;
  readonly caveats: readonly string[];
  readonly violations: readonly IAdvancedAerospaceTechViolation[];
  readonly errors: readonly string[];
}

export interface IAdvancedAerospaceTechValidResult extends IAdvancedAerospaceTechEvaluatedBase {
  readonly status: 'valid';
  readonly fastPathBypassed: boolean;
}

export interface IAdvancedAerospaceTechInvalidResult extends IAdvancedAerospaceTechEvaluatedBase {
  readonly status: 'invalid';
  readonly fastPathBypassed: true;
}

export interface IAdvancedAerospaceTechPartialResult extends IAdvancedAerospaceTechEvaluatedBase {
  readonly status: 'partial';
  readonly fastPathBypassed: true | 'indeterminate';
  readonly coverage: IAdvancedAerospaceTechCoverage;
}

export interface IAdvancedAerospaceTechUnsupportedResult {
  readonly status: 'unsupported';
  readonly family?: AdvancedAerospaceTechFamily;
  readonly unsupportedReasons: readonly string[];
  readonly errors: readonly [];
}

export interface IAdvancedAerospaceTechNotApplicableResult {
  readonly status: 'not-applicable';
  readonly reason: string;
  readonly errors: readonly [];
}

export type AdvancedAerospaceTechEvaluation =
  | IAdvancedAerospaceTechValidResult
  | IAdvancedAerospaceTechInvalidResult
  | IAdvancedAerospaceTechPartialResult
  | IAdvancedAerospaceTechUnsupportedResult
  | IAdvancedAerospaceTechNotApplicableResult;
