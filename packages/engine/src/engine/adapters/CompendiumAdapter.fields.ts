import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

export { normalizedKey };

export function recordField(
  value: unknown,
): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

export function numberField(
  source: Record<string, unknown> | undefined,
  ...fieldNames: readonly string[]
): number | undefined {
  for (const fieldName of fieldNames) {
    const value = source?.[fieldName];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

export function stringField(
  source: Record<string, unknown> | undefined,
  ...fieldNames: readonly string[]
): string | undefined {
  for (const fieldName of fieldNames) {
    const value = source?.[fieldName];
    if (typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}

export function booleanField(
  source: Record<string, unknown> | undefined,
  ...fieldNames: readonly string[]
): boolean {
  return fieldNames.some((fieldName) => source?.[fieldName] === true);
}

export function normalizedStringFields(
  source: Record<string, unknown> | undefined,
  ...fieldNames: readonly string[]
): readonly string[] {
  const values: string[] = [];
  for (const fieldName of fieldNames) {
    const normalized = normalizedKey(source?.[fieldName]);
    if (normalized && !values.includes(normalized)) {
      values.push(normalized);
    }
  }
  return values;
}

/**
 * Whether the unit mounts gear of this name (lower case, letters only): a 'Mech
 * names it in its slots, a vehicle in its equipment.
 */
export function mountsGear(unitData: object, gear: string): boolean {
  const { equipment, criticalSlots } = unitData as Record<string, unknown>;
  const names = [
    ...(Array.isArray(equipment) ? equipment : []).map(
      (entry) => recordField(entry)?.id,
    ),
    ...Object.values(recordField(criticalSlots) ?? {}).flat(),
  ];
  return names.some(
    (name) =>
      typeof name === 'string' &&
      name
        .toLowerCase()
        .replace(/[^a-z]/g, '')
        .includes(gear),
  );
}
