import type { RangedAttackModifierObservation } from './calculationAudit.types';

interface IParsedModifierEntry {
  readonly key: string;
  readonly label: string;
  readonly value: number;
}

interface IParsedModifierBreakdown {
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

function slugifyAuditSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'unnamed';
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
