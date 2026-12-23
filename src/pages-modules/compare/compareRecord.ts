/** @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md */
export type Dict = Readonly<Record<string, unknown>>;

export function asDict(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
