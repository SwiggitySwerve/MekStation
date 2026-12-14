/**
 * Read-only calculation evidence. Values are observations, never inputs to a
 * rule, state change, or replay. Compare like units at a named handoff.
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */
import {
  tonnageDifference,
  toTonnageHundredths,
} from '@/utils/physical/tonnage';

export type CalculationUnit =
  | 't'
  | 'kg'
  | 'BV'
  | 'factor'
  | 'points'
  | 'slots'
  | 'count'
  | 'MP'
  | 'modifier'
  | 'TN'
  | 'hexes'
  | 'rating';
export type CalculationPolicy = 'tonnage' | 'binary64' | 'integer';
export type CalculationStatus =
  | 'exact'
  | 'floating-point'
  | 'rounding'
  | 'different'
  | 'missing'
  | 'invalid';

type Observation = number | null | undefined;

export interface ICalculationStageInput {
  readonly id: string;
  readonly unit: CalculationUnit;
  readonly rule: string;
  readonly policy: CalculationPolicy;
  readonly expected: Observation;
  readonly actual: Observation;
  /** Operand names identify the source fields consumed by this stage. */
  readonly inputs?: Readonly<Record<string, Observation>>;
  /** Accumulator before a small additive term was recovered by subtraction. */
  readonly scale?: number;
  readonly reason?: string;
  /** The upstream reader rejected the observation, e.g. a unit mismatch. */
  readonly invalidReason?: string;
}

export interface ICalculationStage extends Omit<
  ICalculationStageInput,
  'actual' | 'expected' | 'inputs' | 'invalidReason'
> {
  readonly expected: number | null;
  readonly actual: number | null;
  readonly inputs?: Readonly<Record<string, number | null>>;
  readonly status: CalculationStatus;
  readonly rawDelta: number | null;
  readonly decisionDelta: number | null;
}

function finite(value: Observation): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function validReading(value: number, policy: CalculationPolicy): boolean {
  if (policy === 'integer') return Number.isSafeInteger(value);
  if (policy === 'tonnage') return toTonnageHundredths(value) !== undefined;
  return Number.isFinite(value);
}

/** Diagnostic bound only. Small terms extracted from a larger accumulator
 * inherit its representation noise. Never use this to waive a real change
 * at an integer or hundredth-ton threshold. */
function representationNoise(a: number, b: number, scale = 0): boolean {
  const magnitude = Math.max(1, Math.abs(a), Math.abs(b));
  const error = Math.abs(a - b);
  return (
    error <= 1e-12 * magnitude &&
    error <= Number.EPSILON * Math.max(8 * magnitude, 2 * Math.abs(scale))
  );
}

export function calculationStage(
  input: ICalculationStageInput,
): ICalculationStage {
  const { id, rule, unit, policy, scale } = input;
  if (!id.trim() || !rule.trim())
    throw new Error('A calculation stage needs an id and a rule');
  if (policy === 'tonnage' && unit !== 't')
    throw new Error('Tonnage policy requires tons');
  const expected = finite(input.expected);
  const actual = finite(input.actual);
  const operands = Object.entries(input.inputs ?? {});
  const evidence = {
    id,
    unit,
    rule,
    policy,
    expected,
    actual,
    ...(scale !== undefined && Number.isFinite(scale) ? { scale } : {}),
    ...(operands.length
      ? {
          inputs: Object.fromEntries(
            operands.map(([name, value]) => [name, finite(value)]),
          ),
        }
      : {}),
  };
  const problem = (
    status: 'invalid' | 'missing',
    reason: string,
  ): ICalculationStage => ({
    ...evidence,
    status,
    rawDelta: null,
    decisionDelta: null,
    reason: input.reason ?? reason,
  });
  if (input.invalidReason) return problem('invalid', input.invalidReason);
  for (const [name, value] of [
    ['expected', input.expected],
    ['actual', input.actual],
  ] as const) {
    if (value != null && !validReading(value, policy))
      return problem(
        'invalid',
        'Invalid ' + name + ' value (' + String(value) + ')',
      );
  }
  if (scale !== undefined && !Number.isFinite(scale))
    return problem('invalid', 'Invalid accumulator scale');
  for (const [name, value] of operands) {
    if (value == null) return problem('missing', 'Missing input ' + name);
    if (!Number.isFinite(value))
      return problem('invalid', 'Invalid input ' + name);
  }
  if (expected === null || actual === null)
    return problem(
      'missing',
      expected === null ? 'No reference value' : 'No local value',
    );
  const rawDelta = actual - expected;
  const delta =
    policy === 'tonnage' ? tonnageDifference(actual, expected) : rawDelta;
  if (!Number.isFinite(delta) || !Number.isFinite(rawDelta))
    return problem('invalid', 'Difference is out of range');
  const noise =
    policy !== 'integer' &&
    (policy !== 'tonnage' || delta === 0) &&
    representationNoise(actual, expected, scale);
  const status: CalculationStatus =
    rawDelta === 0
      ? 'exact'
      : noise
        ? 'floating-point'
        : delta === 0
          ? 'rounding'
          : 'different';
  return {
    ...evidence,
    status,
    rawDelta,
    decisionDelta: status === 'different' ? delta : 0,
    ...(input.reason ? { reason: input.reason } : {}),
  };
}

export function isCalculationFinding(stage: ICalculationStage): boolean {
  return (
    stage.status === 'different' ||
    stage.status === 'missing' ||
    stage.status === 'invalid'
  );
}

export interface ICalculationSummary {
  readonly stages: number;
  readonly findings: number;
  readonly firstFinding: string | null;
  readonly counts: Readonly<Record<CalculationStatus, number>>;
}

export function emptyCalculationCounts(): Record<CalculationStatus, number> {
  return {
    exact: 0,
    'floating-point': 0,
    rounding: 0,
    different: 0,
    missing: 0,
    invalid: 0,
  };
}

export function summarizeCalculations(
  stages: readonly ICalculationStage[],
): ICalculationSummary {
  if (!stages.length) throw new Error('Empty calculation trace');
  const seen = new Set<string>();
  const counts = emptyCalculationCounts();
  let firstFinding: string | null = null;
  for (const stage of stages) {
    if (seen.has(stage.id))
      throw new Error('Duplicate calculation stage ' + stage.id);
    seen.add(stage.id);
    counts[stage.status]++;
    if (isCalculationFinding(stage)) firstFinding ??= stage.id;
  }
  return {
    stages: stages.length,
    findings: counts.different + counts.missing + counts.invalid,
    firstFinding,
    counts,
  };
}
