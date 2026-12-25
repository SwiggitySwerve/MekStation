import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

export const MATCH_LOG_DB_NAME = 'mekstation-match-log';
export const MATCH_LOG_DB_VERSION = 3;
export const OUTCOME_PUBLICATION_KEY_PATH = [
  'matchId',
  'terminalEventId',
] as const;

export const MATCH_LOG_STORES = {
  MATCH_EVENTS: 'matchEvents',
  MATCHES: 'matches',
  OUTCOME_PUBLICATIONS: 'outcomePublications',
} as const;

export type MatchLogStoreName =
  (typeof MATCH_LOG_STORES)[keyof typeof MATCH_LOG_STORES];

export type MatchLogStatus = 'active' | 'completed' | 'abandoned';

export interface IMatchEventRecord {
  readonly matchId: string;
  readonly sequence: number;
  readonly event: IGameEvent;
  readonly savedAt: string;
}

export interface IMatchMetadataRecord {
  /** The computer plays every side; the player watches. */
  readonly watched?: true;
  readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
  readonly matchId: string;
  readonly hostPeerId: string | null;
  readonly guestPeerId: string | null;
  readonly status: MatchLogStatus;
  readonly lastActivity: string;
}

export interface IMatchMetadataUpsert {
  readonly watched?: true;
  readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
  readonly matchId: string;
  readonly hostPeerId?: string | null;
  readonly guestPeerId?: string | null;
  readonly status?: MatchLogStatus;
  readonly lastActivity?: string;
}

export interface IMatchLogFlushInfo {
  readonly recordCount: number;
  readonly matchIds: readonly string[];
}

export interface IMatchLogStorageOptions {
  readonly dbName?: string;
  readonly dbVersion?: number;
  readonly indexedDB?: IDBFactory;
  readonly now?: () => string;
  /** When a flush of the queued events starts; default: right after this task. */
  readonly scheduleFrame?: (callback: () => void) => void;
  readonly onFlushTransaction?: (info: IMatchLogFlushInfo) => void;
}

export class MatchLogStorageUnavailableError extends Error {
  constructor() {
    super('IndexedDB is unavailable in this environment');
    this.name = 'MatchLogStorageUnavailableError';
  }
}

export class MatchLogStorageError extends Error {
  readonly originalError?: unknown;

  constructor(message: string, originalError?: unknown) {
    super(message);
    this.name = 'MatchLogStorageError';
    this.originalError = originalError;
  }
}
