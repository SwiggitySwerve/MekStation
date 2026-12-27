import type { IFigure } from './unit-bv-parity';

/**
 * Ordered BV stage table and reconstruction primitives.
 * Consumes scripts/java-reference/bv-stages.json directly
 * as the single owner of stage names, fields and operations (MegaMek 48fcb2f64
 * BVCalculator.java:161-168, 274-291, 1159-1183, 1252-1284).
 */
import {
  calculationStage,
  type CalculationUnit,
  type ICalculationStage,
} from '../../packages/engine/src/utils/validation/calculationAudit';
import bvStages from '../java-reference/bv-stages.json';

export type StageOperation = '+' | '-' | '*';
export type StageField =
  | 'defensiveValue'
  | 'offensiveValue'
  | 'baseBV'
  | 'adjustedBV';

export interface IStageSpec {
  readonly key: string;
  readonly method: string;
  readonly field: StageField;
  readonly operation: StageOperation;
}

export const STAGE_SPECS: readonly IStageSpec[] = Object.entries(bvStages).map(
  ([key, [method, field, operation]]) => ({
    key,
    method,
    field: field as StageField,
    operation: operation as StageOperation,
  }),
);

export const STAGE_KEYS: ReadonlySet<string> = new Set(
  STAGE_SPECS.map((spec) => spec.key),
);

export function specsForField(field: StageField): readonly IStageSpec[] {
  return STAGE_SPECS.filter((spec) => spec.field === field);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function stageUnit(operation: StageOperation): CalculationUnit {
  return operation === '*' ? 'factor' : 'BV';
}

/** Java Math.round(double) half-toward-+inf (BVCalculator.java:167, 1253). */
export function roundHalfUp(value: number): number {
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
}

export function stepValue(
  accumulator: number | null,
  value: number | null | undefined,
  operation: StageOperation,
): number | null {
  if (accumulator === null || value == null) return null;
  if (!Number.isFinite(accumulator) || !Number.isFinite(value))
    return Number.NaN;
  if (operation === '+') return accumulator + value;
  if (operation === '-') return accumulator - value;
  return accumulator * value;
}

export function sumTwo(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  return a + b;
}

export function maxFiniteScale(
  ...values: readonly (number | null | undefined)[]
): number | undefined {
  let scale: number | undefined;
  for (const value of values) {
    if (isFiniteNumber(value)) {
      const abs = Math.abs(value);
      scale = scale === undefined ? abs : Math.max(scale, abs);
    }
  }
  return scale;
}

export function nearHalfCrossedReason(
  expectedUnrounded: number | null,
  actualUnrounded: number | null,
  expectedRounded: number | null,
  actualRounded: number | null,
): string | undefined {
  if (
    !isFiniteNumber(expectedUnrounded) ||
    !isFiniteNumber(actualUnrounded) ||
    !isFiniteNumber(expectedRounded) ||
    !isFiniteNumber(actualRounded)
  ) {
    return undefined;
  }
  if (
    expectedRounded !== actualRounded &&
    Math.abs(actualUnrounded - expectedUnrounded) <= 1e-9
  ) {
    return `Near-.5 rounding threshold crossed (${expectedUnrounded} -> ${expectedRounded} vs ${actualUnrounded} -> ${actualRounded})`;
  }
  return undefined;
}

/** The weapon plus ammunition value of the larger side, where both parts are known. */
export function weaponAmmoScale(
  javaTerms?: IFigure['terms'],
  oursTerms?: IFigure['terms'],
): number | undefined {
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

export interface IFieldAuditResult {
  readonly stages: ICalculationStage[];
  readonly javaReconstructed: number | null;
  readonly oursReconstructed: number | null;
}

/** Compare each stage of `field` in order, recording its inputs and moving
 * both running values on from their start values. */
export function auditOrderedStages(options: {
  readonly field: Parameters<typeof specsForField>[0];
  readonly idPrefix: string;
  readonly javaTerms?: IFigure['terms'];
  readonly oursTerms?: IFigure['terms'];
  readonly javaStart: number | null;
  readonly oursStart: number | null;
  readonly javaInputs: Record<string, number | null | undefined>;
  readonly oursInputs: Record<string, number | null | undefined>;
  /** Where MegaMek 48fcb2f64 BVCalculator.java applies these stages. */
  readonly javaLines: string;
  /** Rate a difference in a sum against the running values around it. */
  readonly scaleSums: boolean;
  readonly extraScale?: (stageKey: string) => number | undefined;
}): IFieldAuditResult {
  const { idPrefix, javaTerms, oursTerms, javaInputs, oursInputs } = options;
  const stages: ICalculationStage[] = [];
  let javaAcc = options.javaStart;
  let oursAcc = options.oursStart;

  for (const spec of specsForField(options.field)) {
    const javaVal = javaTerms?.[spec.key];
    const oursVal = oursTerms?.[spec.key];
    javaInputs[spec.key] = javaVal;
    oursInputs[spec.key] = oursVal;
    const javaNext = stepValue(javaAcc, javaVal, spec.operation);
    const oursNext = stepValue(oursAcc, oursVal, spec.operation);
    const scale =
      options.scaleSums && (spec.operation === '+' || spec.operation === '-')
        ? maxFiniteScale(
            javaAcc,
            javaNext,
            oursAcc,
            oursNext,
            options.extraScale?.(spec.key),
          )
        : undefined;
    stages.push(
      calculationStage({
        id: `${idPrefix}stage.${spec.key}`,
        unit: stageUnit(spec.operation),
        rule: `Compare ${spec.method} (${spec.operation}) contribution (MegaMek 48fcb2f64 BVCalculator.java:${options.javaLines})`,
        policy: 'binary64',
        expected: javaVal,
        actual: oursVal,
        ...(scale !== undefined ? { scale } : {}),
      }),
    );
    javaAcc = javaNext;
    oursAcc = oursNext;
  }

  return { stages, javaReconstructed: javaAcc, oursReconstructed: oursAcc };
}

export function auditFieldStages(options: {
  readonly field: 'defensiveValue' | 'offensiveValue';
  readonly idPrefix: string;
  readonly javaTerms?: IFigure['terms'];
  readonly oursTerms?: IFigure['terms'];
  readonly javaObserved: number | null | undefined;
  readonly oursObserved: number | null | undefined;
  readonly extraScale?: (stageKey: string) => number | undefined;
}): IFieldAuditResult {
  const {
    field,
    idPrefix,
    javaTerms,
    oursTerms,
    javaObserved,
    oursObserved,
    extraScale,
  } = options;
  const javaInputs: Record<string, number | null | undefined> = {};
  const oursInputs: Record<string, number | null | undefined> = {};
  const {
    stages,
    javaReconstructed: javaAcc,
    oursReconstructed: oursAcc,
  } = auditOrderedStages({
    field,
    idPrefix,
    javaTerms,
    oursTerms,
    javaStart: 0,
    oursStart: 0,
    javaInputs,
    oursInputs,
    javaLines: '274-291',
    scaleSums: true,
    extraScale,
  });

  stages.push(
    calculationStage({
      id: `${idPrefix}reconstruct.java.${field}`,
      unit: 'BV',
      rule: `Reconstruct Java ${field} from ordered bv-stages.json stages (MegaMek 48fcb2f64 BVCalculator.java:274-291)`,
      policy: 'binary64',
      expected: javaObserved,
      actual: javaAcc,
      inputs: javaInputs,
    }),
  );
  stages.push(
    calculationStage({
      id: `${idPrefix}reconstruct.ours.${field}`,
      unit: 'BV',
      rule: `Reconstruct local ${field} from ordered bv-stages.json stages (MegaMek 48fcb2f64 BVCalculator.java:274-291)`,
      policy: 'binary64',
      expected: oursAcc,
      actual: oursObserved,
      inputs: oursInputs,
    }),
  );
  stages.push(
    calculationStage({
      id: `${idPrefix}${field}`,
      unit: 'BV',
      rule: `Compare observed ${field} aggregate (MegaMek 48fcb2f64 BVCalculator.java:274-291)`,
      policy: 'binary64',
      expected: javaObserved,
      actual: oursObserved,
    }),
  );

  return { stages, javaReconstructed: javaAcc, oursReconstructed: oursAcc };
}
