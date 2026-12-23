export function encounterPath(id: string): string {
  return `/api/encounters/${encodeURIComponent(id)}`;
}
