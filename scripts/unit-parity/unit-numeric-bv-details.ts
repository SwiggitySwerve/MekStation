/**
 * Comparable BV detail term auditing and local-only comparable detail detection.
 * Reuses public foldWeaponTerms and compareTerms from scripts/unit-parity/unit-bv-parity.ts
 * and aligns namespaces to scripts/java-reference/bv-terms.ts.
 */
import {
  calculationStage,
  type CalculationUnit,
  type ICalculationStage,
} from '../../packages/engine/src/utils/validation/calculationAudit';
import { compareTerms, foldWeaponTerms, type IFigure } from './unit-bv-parity';
import {
  STAGE_KEYS,
  isFiniteNumber,
  maxFiniteScale,
} from './unit-numeric-bv-stages';

export type LocalOnlyTermKind = 'comparable-detail' | 'local-metadata';

/** Java trace detail namespaces emitted by scripts/java-reference/bv-terms.ts. */
const COMPARABLE_DETAIL_PREFIXES: readonly string[] = [
  'weapon.',
  'ammo.',
  'equipment.native.',
  'section.',
  'squad.',
  'trooper.',
  'infantry.',
];

/** Flat infantry detail keys emitted by scripts/java-reference/bv-terms.ts. */
const COMPARABLE_FLAT_DETAIL_KEYS: ReadonlySet<string> = new Set([
  'fieldGunWeaponBV',
  'primaryBV',
  'secondaryBV',
]);

const TROOPER_SECTION = /^trooper\.(\d+)\.section\./;

/**
 * Distinguish local-only comparable Java-contract detail keys (such as an
 * unmatched folded weapon location group or ammo pool) from unrelated local
 * breakdown metadata (e.g. pilotMultiplier, heatEfficiency, gyroBV, siBV).
 */
export function classifyLocalOnlyTerm(key: string): LocalOnlyTermKind {
  if (
    COMPARABLE_DETAIL_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
    COMPARABLE_FLAT_DETAIL_KEYS.has(key)
  ) {
    return 'comparable-detail';
  }
  return 'local-metadata';
}

function isIntegerDetailKey(key: string): boolean {
  return key.endsWith('.count') || key === 'squad.strength';
}

function detailUnit(key: string): CalculationUnit {
  if (isIntegerDetailKey(key)) return 'count';
  if (
    key === 'squad.factor' ||
    key.endsWith('.typeModifier') ||
    key.endsWith('.defensiveFactor') ||
    key.endsWith('.speedFactor') ||
    key.endsWith('.offensiveTypeModifier') ||
    key.endsWith('.summaryModifier')
  ) {
    return 'factor';
  }
  return 'BV';
}

/**
 * Accumulator scale for detail keys recovered by subtraction in scripts/java-reference/bv-terms.ts:
 * - ammo.arc.*: offensiveValue - old during LargeAeroBVCalculator.processAmmo (:60-62)
 * - section.* / trooper.N.section.*: offensiveValue - old (:107-108)
 * - infantry.weaponRemainderBV: weaponBV - primary - secondary - guns - anti (:88)
 */
function detailAccumulatorScale(
  key: string,
  javaTerms?: IFigure['terms'],
  oursTerms?: IFigure['terms'],
): number | undefined {
  if (key.startsWith('ammo.arc.')) {
    const javaPool =
      isFiniteNumber(javaTerms?.weaponBV) && isFiniteNumber(javaTerms?.ammoBV)
        ? javaTerms.weaponBV + javaTerms.ammoBV
        : undefined;
    const oursPool =
      isFiniteNumber(oursTerms?.weaponBV) && isFiniteNumber(oursTerms?.ammoBV)
        ? oursTerms.weaponBV + oursTerms.ammoBV
        : undefined;
    return maxFiniteScale(javaPool, oursPool);
  }
  if (key.startsWith('section.') || key === 'infantry.weaponRemainderBV') {
    return maxFiniteScale(javaTerms?.weaponBV, oursTerms?.weaponBV);
  }
  const trooperMatch = TROOPER_SECTION.exec(key);
  if (trooperMatch) {
    const weaponKey = `trooper.${trooperMatch[1]}.weaponBV`;
    return maxFiniteScale(javaTerms?.[weaponKey], oursTerms?.[weaponKey]);
  }
  return undefined;
}

export function auditDetailTerms(options: {
  readonly javaTerms?: IFigure['terms'];
  readonly oursTerms?: IFigure['terms'];
  readonly handledDetailKeys: ReadonlySet<string>;
}): ICalculationStage[] {
  const { javaTerms, oursTerms, handledDetailKeys } = options;
  const stages: ICalculationStage[] = [];

  for (const comparison of compareTerms(javaTerms, oursTerms)) {
    if (
      STAGE_KEYS.has(comparison.term) ||
      handledDetailKeys.has(comparison.term)
    ) {
      continue;
    }
    const policy = isIntegerDetailKey(comparison.term) ? 'integer' : 'binary64';
    const scale =
      policy === 'binary64'
        ? detailAccumulatorScale(comparison.term, javaTerms, oursTerms)
        : undefined;
    stages.push(
      calculationStage({
        id: `bv.detail.${comparison.term}`,
        unit: detailUnit(comparison.term),
        rule: `Compare folded BV detail term ${comparison.term} (scripts/java-reference/bv-terms.ts; unit-bv-parity.ts:159-199)`,
        policy,
        expected: comparison.java,
        actual: comparison.ours,
        ...(scale !== undefined ? { scale } : {}),
      }),
    );
  }

  const foldedJava = foldWeaponTerms(javaTerms);
  const foldedOurs = foldWeaponTerms(oursTerms);
  if (foldedOurs) {
    for (const key of Object.keys(foldedOurs).sort()) {
      if (STAGE_KEYS.has(key) || handledDetailKeys.has(key)) continue;
      if (
        foldedJava !== undefined &&
        Object.prototype.hasOwnProperty.call(foldedJava, key)
      ) {
        continue;
      }
      if (classifyLocalOnlyTerm(key) !== 'comparable-detail') continue;
      stages.push(
        calculationStage({
          id: `bv.unexpectedDetail.${key}`,
          unit: detailUnit(key),
          rule: `Unexpected local-only comparable BV detail ${key} absent from Java reference (scripts/java-reference/bv-terms.ts; unit-bv-parity.ts:159-177)`,
          policy: isIntegerDetailKey(key) ? 'integer' : 'binary64',
          expected: null,
          actual: foldedOurs[key],
          reason: javaTerms
            ? `Unexpected local-only comparable detail ${key}`
            : `No Java reference term map for comparable detail ${key}`,
        }),
      );
    }
  }

  return stages;
}
