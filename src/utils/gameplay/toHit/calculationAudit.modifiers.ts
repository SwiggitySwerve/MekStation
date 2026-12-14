import {
  calculationStage,
  type ICalculationStage,
} from '@/utils/validation/calculationAudit';

import type { RangedAttackModifierObservation } from './calculationAudit.types';

import { capRangedTargetNumber } from './aggregation';

export interface IParsedModifierEntry {
  readonly key: string;
  readonly label: string;
  readonly value: number;
}

export interface IParsedModifierBreakdown {
  readonly present: boolean;
  readonly base: number | undefined;
  readonly modifiers: ReadonlyMap<string, IParsedModifierEntry>;
  readonly modifierSum: number | undefined;
  readonly totalSum: number | undefined;
}

const RANGE_BRACKET_MODIFIER_PATTERN = /^range\s*\(/i;

export function isBaseModifier(
  modifier: RangedAttackModifierObservation,
): boolean {
  return modifier.source === 'base';
}

export function slugifyAuditSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'unnamed';
}

export function sanitizeWeaponStageSegment(weaponId: string): string {
  const cleaned = weaponId
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'weapon';
}

export function canonicalModifierKey(
  modifier: RangedAttackModifierObservation,
): string {
  if (
    modifier.source === 'range' &&
    RANGE_BRACKET_MODIFIER_PATTERN.test(modifier.name.trim())
  ) {
    return 'range';
  }
  return slugifyAuditSegment(modifier.name);
}

/**
 * Parse a modifier list into base Gunnery and per-key integer contributions
 * without inventing combat rules. Preserves non-integer/non-finite readings
 * directly so `calculationStage(..., policy: 'integer')` flags `'invalid'`
 * even if multiple fractional entries would otherwise sum to an integer.
 */
export function parseModifierBreakdown(
  modifiers: readonly RangedAttackModifierObservation[] | undefined,
): IParsedModifierBreakdown {
  if (!modifiers) {
    return {
      present: false,
      base: undefined,
      modifiers: new Map(),
      modifierSum: undefined,
      totalSum: undefined,
    };
  }

  let base: number | undefined;
  const map = new Map<string, IParsedModifierEntry>();
  let modifierSum = 0;
  let invalidSumValue: number | undefined;

  for (const modifier of modifiers) {
    const validInt = Number.isSafeInteger(modifier.value);
    if (isBaseModifier(modifier)) {
      if (base === undefined) {
        base = modifier.value;
      } else if (!Number.isSafeInteger(base)) {
        // Keep the first invalid base reading intact.
      } else if (!validInt) {
        base = modifier.value;
      } else {
        base += modifier.value;
      }
      continue;
    }

    const key = canonicalModifierKey(modifier);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        label: modifier.name,
        value: modifier.value,
      });
    } else if (!Number.isSafeInteger(existing.value)) {
      // Preserve invalid reading; never allow another entry to mask it.
    } else if (!validInt) {
      map.set(key, {
        key,
        label: existing.label,
        value: modifier.value,
      });
    } else {
      map.set(key, {
        key,
        label: existing.label,
        value: existing.value + modifier.value,
      });
    }

    if (invalidSumValue === undefined) {
      if (!validInt) {
        invalidSumValue = modifier.value;
      } else {
        modifierSum += modifier.value;
      }
    }
  }

  const resolvedModifierSum =
    invalidSumValue !== undefined ? invalidSumValue : modifierSum;
  const totalSum =
    base === undefined
      ? undefined
      : Number.isSafeInteger(base) && Number.isSafeInteger(resolvedModifierSum)
        ? base + resolvedModifierSum
        : !Number.isSafeInteger(base)
          ? base
          : resolvedModifierSum;

  return {
    present: true,
    base,
    modifiers: map,
    modifierSum: resolvedModifierSum,
    totalSum,
  };
}

export function modifierValueByKey(
  breakdown: IParsedModifierBreakdown,
  key: string,
): number | undefined {
  if (!breakdown.present) return undefined;
  return breakdown.modifiers.get(key)?.value ?? 0;
}

export function compareModifierBreakdowns(options: {
  readonly prefix: string;
  readonly expected: IParsedModifierBreakdown;
  readonly actual: IParsedModifierBreakdown;
  readonly expectedLabel: string;
  readonly actualLabel: string;
  readonly missingActualReason?: string;
}): ICalculationStage[] {
  const {
    prefix,
    expected,
    actual,
    expectedLabel,
    actualLabel,
    missingActualReason,
  } = options;
  const stages: ICalculationStage[] = [
    calculationStage({
      id: `${prefix}.base`,
      unit: 'modifier',
      rule: `Compare base gunnery modifier from ${expectedLabel} to ${actualLabel}`,
      policy: 'integer',
      expected: expected.base,
      actual: actual.base,
      ...(!actual.present && missingActualReason
        ? { reason: missingActualReason }
        : {}),
    }),
  ];

  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();
  for (const key of expected.modifiers.keys()) {
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      orderedKeys.push(key);
    }
  }
  for (const key of actual.modifiers.keys()) {
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      orderedKeys.push(key);
    }
  }

  for (const key of orderedKeys) {
    const label =
      expected.modifiers.get(key)?.label ??
      actual.modifiers.get(key)?.label ??
      key;
    stages.push(
      calculationStage({
        id: `${prefix}.modifier.${key}`,
        unit: 'modifier',
        rule: `Compare "${label}" modifier from ${expectedLabel} to ${actualLabel}`,
        policy: 'integer',
        expected: expected.present
          ? (expected.modifiers.get(key)?.value ?? 0)
          : undefined,
        actual: actual.present
          ? (actual.modifiers.get(key)?.value ?? 0)
          : undefined,
        ...(!actual.present && missingActualReason
          ? { reason: missingActualReason }
          : {}),
      }),
    );
  }

  return stages;
}

export function buildSumToFinalTnStage(options: {
  readonly id: string;
  readonly layerLabel: string;
  readonly breakdown: IParsedModifierBreakdown;
  readonly finalToHit: number | null | undefined;
  readonly reason?: string;
}): ICalculationStage {
  const { id, layerLabel, breakdown, finalToHit, reason } = options;
  return calculationStage({
    id,
    unit: 'TN',
    rule: `Verify ${layerLabel} sums every modifier before capping the final target number`,
    policy: 'integer',
    // Leave malformed terms visible even when larger than the cap.
    expected:
      breakdown.totalSum !== undefined &&
      Number.isSafeInteger(breakdown.totalSum)
        ? capRangedTargetNumber(breakdown.totalSum)
        : breakdown.totalSum,
    actual: finalToHit,
    inputs: {
      base: breakdown.base,
      modifierSum: breakdown.modifierSum,
      uncapped: breakdown.totalSum,
    },
    ...(reason ? { reason } : {}),
  });
}
