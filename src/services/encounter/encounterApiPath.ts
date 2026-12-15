/** @spec openspec/specs/encounter-system/spec.md */
export function encounterPath(id: string): string {
  return `/api/encounters/${encodeURIComponent(id)}`;
}
