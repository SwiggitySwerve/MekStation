/**
 * Whom a 'Mech's cockpit seats. New limits carry it. Limits saved before that
 * are not changed: each load, and each launch on the server, reads it from the
 * design again and keeps it here, in memory only.
 */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

type CrewLimits = Pick<IUnitMaxState, 'crewRole' | 'mechCrew'> | undefined;

const known = new Map<string, MechCrewType | null>();
const listeners = new Set<() => void>();

/** A 'Mech's limits, or older ones that do not name a trade either. */
const mayBeMech = (limits: CrewLimits): limits is IUnitMaxState =>
  limits !== undefined &&
  (limits.crewRole ?? CampaignPersonnelRole.PILOT) ===
    CampaignPersonnelRole.PILOT;

/** Null for one pilot; undefined for other units and while nobody has read it. */
export function mechCrewOf(
  limits: CrewLimits,
): MechCrewType | null | undefined {
  if (limits?.mechCrew !== undefined) return limits.mechCrew;
  // By content, because a refresh reads the same limits as new objects.
  return mayBeMech(limits) ? known.get(JSON.stringify(limits)) : undefined;
}

/** Whether these can be a 'Mech's limits whose seats still have to be read. */
export const lacksMechCrew = (limits: CrewLimits): boolean =>
  mayBeMech(limits) && mechCrewOf(limits) === undefined;

export function rememberMechCrew(
  limits: IUnitMaxState,
  mechCrew: MechCrewType | null | undefined,
): void {
  if (mechCrew === undefined || !lacksMechCrew(limits)) return;
  known.set(JSON.stringify(limits), mechCrew);
  listeners.forEach((listener) => listener());
}

/**
 * What a load writes over `saved`: `next`, whose crew is only remembered
 * unless the save had one.
 */
export function withMechCrewAsSaved(
  saved: IUnitMaxState,
  next: IUnitMaxState,
): IUnitMaxState {
  if (next.mechCrew === undefined || saved.mechCrew !== undefined) return next;
  const { mechCrew, ...limits } = next;
  rememberMechCrew(limits, mechCrew);
  return limits;
}

/** For screens, which can be open before a load has read the designs. */
export function subscribeMechCrews(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const mechCrewsKnown = (): number => known.size;
