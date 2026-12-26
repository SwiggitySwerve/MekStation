import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

/** Said wherever a battle is held back for its pilots. */
export const PILOTS_NOT_LOADED =
  'The pilots could not be loaded, so the battle cannot start.';

/**
 * The pilot of a slot, `undefined` for a slot without one. An assigned pilot
 * who is not loaded throws: with made-up skills it would be another battle.
 */
export function assignedPilot(
  pilotId: string | null | undefined,
  pilotById: (id: string) => IPilot | null | undefined,
): IPilot | undefined {
  if (!pilotId) return undefined;
  const pilot = pilotById(pilotId);
  if (!pilot) throw new Error(PILOTS_NOT_LOADED);
  return pilot;
}

/** Whether every pilot the force sends into battle is loaded. */
export function pilotsLoaded(
  force: IForce | undefined,
  pilotById: (id: string) => IPilot | null | undefined,
): boolean {
  return !force?.assignments.some(
    ({ unitId, pilotId }) => unitId && pilotId && !pilotById(pilotId),
  );
}
