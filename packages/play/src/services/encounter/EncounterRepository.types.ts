/** @spec openspec/specs/encounter-system/spec.md */
import type {
  ICreateEncounterInput,
  IEncounter,
  IUpdateEncounterInput,
  EncounterStatus,
} from '@/types/encounter';
import type { IGameEvent } from '@/types/gameplay';

import type { IEncounterSessionLinkOptions } from './EncounterLifecycle';

export enum EncounterErrorCode {
  NotFound = 'NOT_FOUND',
  DuplicateName = 'DUPLICATE_NAME',
  ValidationError = 'VALIDATION_ERROR',
  DatabaseError = 'DATABASE_ERROR',
  InvalidStatus = 'INVALID_STATUS',
}

export interface IEncounterOperationResult {
  readonly success: boolean;
  readonly id?: string;
  readonly error?: string;
  readonly errorCode?: EncounterErrorCode;
}

export interface IEncounterWithRawForceIds {
  readonly encounter: IEncounter;
  readonly rawForceIds: {
    readonly playerForceId: string | null;
    readonly opponentForceId: string | null;
  };
}

export interface IEncounterRepository {
  initialize(): void;
  createEncounter(input: ICreateEncounterInput): IEncounterOperationResult;
  getEncounterById(id: string): IEncounter | null;
  getEncounterWithRawIds(id: string): IEncounterWithRawForceIds | null;
  getAllEncounters(): readonly IEncounter[];
  getAllEncountersWithRawIds(): readonly IEncounterWithRawForceIds[];
  getEncountersByStatus(status: EncounterStatus): readonly IEncounter[];
  updateEncounter(
    id: string,
    input: IUpdateEncounterInput,
  ): IEncounterOperationResult;
  deleteEncounter(id: string): IEncounterOperationResult;
  setEncounterStatus(
    id: string,
    status: EncounterStatus,
  ): IEncounterOperationResult;
  battleRules(
    encounter: IEncounter,
    campaignId?: string | null,
  ): ReturnType<
    typeof import('@/lib/campaign/authority/encounterRules').readEncounterRules
  >;
  canPublishEncounter(
    encounterId: string,
    matchId: string,
    events: readonly IGameEvent[],
  ): boolean;
  linkGameSession(
    encounterId: string,
    gameSessionId: string,
    options?: IEncounterSessionLinkOptions,
    events?: readonly IGameEvent[],
  ): IEncounterOperationResult;
  completeEncounter(
    encounterId: string,
    gameSessionId: string,
    events?: readonly IGameEvent[],
  ): IEncounterOperationResult;
  clearForceReference(forceId: string): {
    affectedEncounterIds: readonly string[];
  };
}
