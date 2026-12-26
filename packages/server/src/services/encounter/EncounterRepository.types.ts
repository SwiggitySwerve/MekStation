import type { IEncounter } from '@/types/encounter';

export interface IEncounterWithRawForceIds {
  readonly encounter: IEncounter;
  readonly rawForceIds: {
    readonly playerForceId: string | null;
    readonly opponentForceId: string | null;
  };
  /** Solo operations prepared this battle and fight it. */
  readonly soloOperation: boolean;
}
