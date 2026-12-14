/**
 * Pure reusable evaluator for pinned MegaMek `TestEntity.hasIllegalTechLevels`
 * on native `SmallCraft`, `DropShip`, `JumpShip`, `WarShip`, and `SpaceStation`
 * BLK documents — the exact verification rule that consumes `gameYear` on
 * `TestSmallCraft` and `TestAdvancedAerospace`.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSmallCraft.java:579,584-588`, `TestAdvancedAerospace.java:680,687-691`
 *   - `TestEntity.java:120-122,1235-1454,1612-1622`
 *   - `CompositeTechLevel.java:87-139,237-269,576-578,724-738`
 *   - `Entity.java:1538-1541,1714-1736,1899-1932,5099-5102,17365-17370,19205-19210`
 *   - `EquipmentType.java:1653-1675`, `ITechnology.java:85-99,185-216`
 */

import type { SimpleRulesOrdinal } from '../unitTechnology';
import type {
  AdvancedAerospaceTechEvaluation,
  IAdvancedAerospaceEquipmentTechFact,
  IAdvancedAerospaceTechOptions,
  IUnavailableEquipmentTechDiagnostic,
} from './advancedTechnology.types';
import type { Source } from './sourceWeight';

import { DATE_NONE, isIntroducedByValidationYear } from '../validationYear';
import {
  DROPSHIP_COLLAR_NO_BOOM,
  resolveLargeAerospaceChassisFact,
  TA_ARMORED_COMPONENT,
  TA_DROPSHIP_COLLAR,
  TA_MIXED_TECH,
  TA_PLACEHOLDER_ENGINE,
  type ISystemTechComponentFact,
} from './advancedTechnologyFacts';
import {
  extractAdvancedAerospaceTechInputs,
  isNativeAdvancedAerospaceSource,
} from './advancedTechnologySource';
import {
  isOppositeTechBase,
  scanAdvancedAerospaceStage2Violations,
  type IResolvedAdvancedAerospaceMount,
} from './advancedTechnologyStage2';

export { isNativeAdvancedAerospaceSource };
export type {
  AdvancedAerospaceEquipmentTechResolver,
  AdvancedAerospaceTechBase,
  AdvancedAerospaceTechEvaluation,
  AdvancedAerospaceTechFamily,
  AdvancedAerospaceTechVerifier,
  AdvancedAerospaceTechViolationKind,
  AdvancedAerospaceTechViolationReason,
  EquipmentTechFactResolution,
  IAdvancedAerospaceEquipmentTechFact,
  IAdvancedAerospaceEquipmentTechQuery,
  IAdvancedAerospaceTechCoverage,
  IAdvancedAerospaceTechInvalidResult,
  IAdvancedAerospaceTechNotApplicableResult,
  IAdvancedAerospaceTechOptions,
  IAdvancedAerospaceTechPartialResult,
  IAdvancedAerospaceTechUnsupportedResult,
  IAdvancedAerospaceTechValidResult,
  IAdvancedAerospaceTechViolation,
  IUnavailableEquipmentTechDiagnostic,
} from './advancedTechnology.types';

const EQUIPMENT_FACT_REMAINING_NEED =
  'Pinned MegaMek 48fcb2f64 ITechnology facts (isAmmo, techBase, introIS, introClan, minRulesLevelIS, minRulesLevelClan, minRulesLevelAny) for mounted equipment/ammunition tokens via resolveEquipmentTech.';

interface ICompositeAccumulator {
  earliest: number;
  minRulesLevel: SimpleRulesOrdinal;
}

function createCompositeAccumulator(
  chassisFact: ISystemTechComponentFact,
  isClan: boolean,
  isMixedTech: boolean,
): ICompositeAccumulator {
  // CompositeTechLevel.java:93: always queries chassis side `clan` even on mixed units.
  const earliest = isClan ? chassisFact.introClan : chassisFact.introIS;
  const rawMin = isMixedTech
    ? chassisFact.minRulesLevelAny
    : isClan
      ? chassisFact.minRulesLevelClan
      : chassisFact.minRulesLevelIS;
  // All 5 large aerospace chassis TAs have staticTechLevel >= STANDARD (1).
  const minRulesLevel: SimpleRulesOrdinal =
    rawMin === 4 ? 4 : (Math.max(1, rawMin) as SimpleRulesOrdinal);
  return { earliest, minRulesLevel };
}

function foldSystemCompositeComponent(
  acc: ICompositeAccumulator,
  component: Pick<
    ISystemTechComponentFact,
    | 'introIS'
    | 'introClan'
    | 'minRulesLevelIS'
    | 'minRulesLevelClan'
    | 'minRulesLevelAny'
  >,
  isClan: boolean,
  isMixedTech: boolean,
): void {
  const intro = isClan ? component.introClan : component.introIS;
  if (intro > acc.earliest) acc.earliest = intro;
  // Bare TechAdvancement objects have side-specific getCommonDate(boolean) (TechAdvancement.java:605-607).
  const compMin = isMixedTech
    ? component.minRulesLevelAny
    : isClan
      ? component.minRulesLevelClan
      : component.minRulesLevelIS;
  if (compMin === 4) return;
  if (acc.minRulesLevel < 4 && compMin > acc.minRulesLevel) {
    acc.minRulesLevel = compMin;
  }
}

function foldEquipmentCompositeComponent(
  acc: ICompositeAccumulator,
  fact: IAdvancedAerospaceEquipmentTechFact,
  isClan: boolean,
  isMixedTech: boolean,
): void {
  // CompositeTechLevel.java:241: earliest always uses chassis side `clan` even when mixed.
  const intro = isClan ? fact.introClan : fact.introIS;
  if (intro > acc.earliest) acc.earliest = intro;
  // EquipmentType.java:1653-1675 overrides 2-arg proto/prod(clan, faction) (side-specific),
  // but does NOT override 1-arg getCommonDate(clan) -> universe-wide (ITechnology.java:97-99).
  const effectiveMin = isMixedTech
    ? fact.minRulesLevelAny
    : fact.minRulesLevelAny <= 1
      ? fact.minRulesLevelAny
      : intro === DATE_NONE
        ? 4
        : isClan
          ? fact.minRulesLevelClan
          : fact.minRulesLevelIS;
  if (effectiveMin === 4) return;
  if (acc.minRulesLevel < 4 && effectiveMin > acc.minRulesLevel) {
    acc.minRulesLevel = effectiveMin;
  }
}

/**
 * Evaluate pinned MegaMek `TestEntity.hasIllegalTechLevels` (`TestEntity.java:1238-1454`)
 * for native `SmallCraft`, `DropShip`, `JumpShip`, `WarShip`, and `SpaceStation`
 * BLK sources.
 */
export function evaluateAdvancedAerospaceTechnology(
  source: Source,
  options?: IAdvancedAerospaceTechOptions,
): AdvancedAerospaceTechEvaluation {
  const extracted = extractAdvancedAerospaceTechInputs(source, options);
  if (extracted.kind === 'not-applicable') {
    return { status: 'not-applicable', reason: extracted.reason, errors: [] };
  }
  if (extracted.kind === 'unsupported') {
    return {
      status: 'unsupported',
      ...(extracted.family ? { family: extracted.family } : {}),
      unsupportedReasons: extracted.reasons,
      errors: [],
    };
  }

  const inp = extracted.inputs;
  const fallbackPrefix: 'Clan ' | 'IS ' =
    inp.unitCompoundTechLevel === 2 ? 'Clan ' : 'IS ';
  const resolvedMounts: IResolvedAdvancedAerospaceMount[] = [];
  const unavailableMounts: IUnavailableEquipmentTechDiagnostic[] = [];
  let failedEquipmentCount = 0;

  for (const mount of inp.mounts) {
    if (!options?.resolveEquipmentTech) {
      unavailableMounts.push({
        lookupToken: mount.lookupToken,
        rawLine: mount.rawLine,
        location: mount.location,
        reason: 'No equipment technology fact resolver provided',
      });
      continue;
    }
    const res = options.resolveEquipmentTech({
      lookupToken: mount.lookupToken,
      rawLine: mount.rawLine,
      location: mount.location,
      isAmmoTokenHint: mount.isAmmoTokenHint,
      ...(mount.ammoShots !== undefined ? { ammoShots: mount.ammoShots } : {}),
      unitTech: {
        chassisTechBase: inp.identity.chassisTechBase,
        isClan: inp.isClan,
        isMixedTech: inp.isMixedTech,
        compoundTechLevel: inp.unitCompoundTechLevel,
        fallbackPrefix,
      },
    });
    if (res.status === 'resolved') {
      resolvedMounts.push({ location: mount.location, fact: res.fact });
    } else if (res.status === 'failed-equipment') {
      failedEquipmentCount++;
    } else {
      unavailableMounts.push({
        lookupToken: mount.lookupToken,
        rawLine: mount.rawLine,
        location: mount.location,
        reason:
          res.reason ??
          `Unavailable pinned ITechnology fact for "${mount.lookupToken}"`,
      });
    }
  }

  const chassisFact = resolveLargeAerospaceChassisFact({
    family: inp.family,
    isPrimitive: inp.isPrimitive,
    isModularOrKFAdapter: inp.isModularOrKFAdapter,
    tonnage: inp.tonnage,
  });
  const composite = createCompositeAccumulator(
    chassisFact,
    inp.isClan,
    inp.isMixedTech,
  );
  foldSystemCompositeComponent(
    composite,
    TA_PLACEHOLDER_ENGINE,
    inp.isClan,
    inp.isMixedTech,
  );
  foldSystemCompositeComponent(
    composite,
    inp.armor.compositeFact,
    inp.isClan,
    inp.isMixedTech,
  );
  if (inp.isMixedTech) {
    foldSystemCompositeComponent(
      composite,
      TA_MIXED_TECH,
      inp.isClan,
      inp.isMixedTech,
    );
  }
  foldSystemCompositeComponent(
    composite,
    inp.structureFact,
    inp.isClan,
    inp.isMixedTech,
  );
  if (inp.family === 'dropShip' && inp.collarType !== DROPSHIP_COLLAR_NO_BOOM) {
    foldSystemCompositeComponent(
      composite,
      TA_DROPSHIP_COLLAR,
      inp.isClan,
      inp.isMixedTech,
    );
  }
  for (const { fact } of resolvedMounts) {
    if (fact.ignoredForTechLevel) continue;
    foldEquipmentCompositeComponent(
      composite,
      fact,
      inp.isClan,
      inp.isMixedTech,
    );
    if (fact.isArmored) {
      foldSystemCompositeComponent(
        composite,
        TA_ARMORED_COMPONENT,
        inp.isClan,
        inp.isMixedTech,
      );
    }
  }

  const caveats: string[] = [];
  if (inp.isMixedTech) {
    caveats.push(
      'Mixed-tech earliest date follows pinned CompositeTechLevel.java:241 (chassis side only; opposite-side mounts return DATE_NONE for earliest while contributing to minimum rules level).',
    );
  }
  if (
    !inp.isMixedTech &&
    isOppositeTechBase(inp.armor.compositeFact.techBase, inp.isClan, false)
  ) {
    caveats.push(
      `Non-mixed unit mounts opposite-side armor (${inp.armor.stage2ArmorTypeName}); armor contributes DATE_NONE to earliestTechDate and is checked only when Stage 1 fast-path is bypassed.`,
    );
  }
  if (inp.exemptedByIllegalDesignQuirk) {
    caveats.push(
      'Unit carries illegal_design quirk; TestSmallCraft/TestAdvancedAerospace.correctEntity overrides final validity to true after hasIllegalTechLevels.',
    );
  }
  if (inp.exemptedByCanonBuild) {
    caveats.push(
      'The official unit list, MUL id and recognized build reason establish a canon exception to final validity.',
    );
  }

  // Stage 1 Fast-Path Gate (`TestEntity.java:1248-1253`, exact margin = 0).
  const hasUnavailableMounts = unavailableMounts.length > 0;
  const knownFastPathCondition =
    inp.unitTechLevelOrdinal >= composite.minRulesLevel &&
    isIntroducedByValidationYear(composite.earliest, inp.validationYears, 0);

  const baseFields = {
    family: inp.family,
    verifier: inp.verifier,
    technology: inp.identity,
    unitCompoundTechLevel: inp.unitCompoundTechLevel,
    unitTechLevelOrdinal: inp.unitTechLevelOrdinal,
    ammoTechLevel: inp.ammoTechLevel,
    ammoRulesLevelOrdinal: inp.ammoRulesLevelOrdinal,
    minimumRulesLevelOrdinal: composite.minRulesLevel,
    earliestTechDate: composite.earliest,
    validationYears: inp.validationYears,
    usedOriginalBuildYear: inp.usedOriginalBuildYear,
    exemptedByIllegalDesignQuirk: inp.exemptedByIllegalDesignQuirk,
    exemptedByCanonBuild: inp.exemptedByCanonBuild,
    caveats,
  };

  if (!hasUnavailableMounts && knownFastPathCondition) {
    return {
      status: 'valid',
      ...baseFields,
      fastPathBypassed: false,
      violations: [],
      errors: [],
    };
  }
  if (hasUnavailableMounts && knownFastPathCondition) {
    return {
      status: 'partial',
      ...baseFields,
      fastPathBypassed: 'indeterminate',
      violations: [],
      errors: [],
      coverage: {
        totalMountCount: inp.mounts.length,
        resolvedMountCount: resolvedMounts.length,
        failedEquipmentCount,
        unavailableMounts,
        fastPathStatus: 'indeterminate',
        remainingNeed: EQUIPMENT_FACT_REMAINING_NEED,
      },
    };
  }

  const violations = scanAdvancedAerospaceStage2Violations(
    inp,
    resolvedMounts,
    composite.minRulesLevel,
  );
  const errors = violations.map((v) => v.message);

  if (hasUnavailableMounts) {
    return {
      status: 'partial',
      ...baseFields,
      fastPathBypassed: true,
      violations,
      errors,
      coverage: {
        totalMountCount: inp.mounts.length,
        resolvedMountCount: resolvedMounts.length,
        failedEquipmentCount,
        unavailableMounts,
        fastPathStatus: 'bypassed-confirmed',
        remainingNeed: EQUIPMENT_FACT_REMAINING_NEED,
      },
    };
  }
  return violations.length > 0
    ? {
        status: 'invalid',
        ...baseFields,
        fastPathBypassed: true,
        violations,
        errors,
      }
    : {
        status: 'valid',
        ...baseFields,
        fastPathBypassed: true,
        violations: [],
        errors: [],
      };
}

/**
 * Error adapter for `assessAerospaceSource` / unit handlers.
 * Returns only mathematically confirmed violations, and honors the
 * `TestSmallCraft.java:584-587` / `TestAdvancedAerospace.java:687-690`
 * `illegal_design` / `invalidSourceBuildReasons` exemption.
 */
export function advancedAerospaceTechnologyErrors(
  source: Source,
  options?: IAdvancedAerospaceTechOptions,
): string[] {
  const result = evaluateAdvancedAerospaceTechnology(source, options);
  if (
    result.status === 'not-applicable' ||
    result.status === 'unsupported' ||
    result.status === 'valid'
  ) {
    return [];
  }
  if (result.exemptedByIllegalDesignQuirk || result.exemptedByCanonBuild) {
    return [];
  }
  return [...result.errors];
}
