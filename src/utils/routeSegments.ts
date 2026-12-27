/**
 * The first value of a route or query parameter; null when it is absent,
 * empty or still the `[name]` placeholder of the page's route template.
 */
export function routeParam(
  value: string | string[] | undefined,
): string | null {
  const candidate = Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
  if (!candidate || /^\[[^\]]+\]$/.test(candidate)) return null;
  return candidate;
}

/** A path segment URL-decoded, or as it stands when an escape is malformed. */
export function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
