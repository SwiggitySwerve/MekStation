import type { IEncounter } from '@/types/encounter';

export interface IRawForceIds {
  readonly playerForceId: string | null;
  readonly opponentForceId: string | null;
}

export interface IEncounterBrokenRefs {
  readonly playerForceMissing: boolean;
  readonly opponentForceMissing: boolean;
}

/** A side is missing when a forceId is stored and its force hydrated to null (deleted); undefined is an empty slot. */
export function encounterBrokenRefs(
  encounter: IEncounter,
  rawForceIds: IRawForceIds,
): IEncounterBrokenRefs {
  const playerForceMissing =
    rawForceIds.playerForceId !== null && encounter.playerForce === null;
  const opponentForceMissing =
    rawForceIds.opponentForceId !== null && encounter.opponentForce === null;
  return { playerForceMissing, opponentForceMissing };
}
