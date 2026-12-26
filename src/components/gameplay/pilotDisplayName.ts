/**
 * Pilot label shared by the in-game record sheet and the unit inspector.
 *
 * Only a name that reached the session's `pilotNames` map is shown. The raw
 * `pilotRef` is a vault or builder id, so an unresolved pilot reads "Unknown
 * Pilot" on both surfaces. Only the lobby puts a name there
 * (`lobbyPilotNames`).
 */
import type { IGameUnit } from '@/types/gameplay';

const UNKNOWN_PILOT_NAME = 'Unknown Pilot';

export function pilotDisplayName(
  pilotNames: Readonly<Record<string, string>> | undefined,
  unitId: string,
): string {
  return pilotNames?.[unitId] || UNKNOWN_PILOT_NAME;
}

/**
 * The pilots of a hosted battle. The lobby sends a pilot's name as `pilotRef`
 * (`matchRoster.ts`). A unit without one gets an id ending in `-pilot`, a unit
 * of a campaign carries its pilot's id, and a hidden enemy carries nothing.
 */
export function lobbyPilotNames(
  units: readonly IGameUnit[],
): Record<string, string> {
  return Object.fromEntries(
    units
      .filter(
        ({ pilotRef, campaignCondition }) =>
          !campaignCondition && !pilotRef.endsWith('-pilot'),
      )
      .map(({ id, pilotRef }) => [id, pilotRef]),
  );
}
