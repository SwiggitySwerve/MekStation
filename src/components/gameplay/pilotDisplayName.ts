/**
 * Pilot label shared by the in-game record sheet and the unit inspector.
 *
 * Only a name that reached the session's `pilotNames` map is shown. The raw
 * `pilotRef` is a vault or builder id, never a display name, so an
 * unresolved pilot reads "Unknown Pilot" on both surfaces.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

export const UNKNOWN_PILOT_NAME = 'Unknown Pilot';

export function pilotDisplayName(
  pilotNames: Readonly<Record<string, string>> | undefined,
  unitId: string,
): string {
  return pilotNames?.[unitId] || UNKNOWN_PILOT_NAME;
}
