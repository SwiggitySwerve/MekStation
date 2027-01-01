/**
 * What a local battle borrows from the app around it: somewhere to save the
 * match log, and a way to tell the player that a save failed. The engine has
 * neither. The web app passes them in once, from `lib/p2p/localBattleHost.ts`,
 * before any page runs. With none, as on the server, nothing is saved.
 */
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { ICampaignLaunchRecord } from '@/types/campaign/BattleUnitManifest';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type {
  IOutcomePublicationRecord,
  IPendingOutcomePublication,
} from './combatOutcomeJournal';

/**
 * The name of the error with which a match log refuses an event because another
 * tab has gone on with the match. The battle is then settled there, not here.
 */
export const MATCH_TAKEN_ERROR = 'MatchLogTakenError';

/** The parts of a saved match log that a session reads and writes. */
export interface IInteractiveMatchLog {
  appendEvent(
    matchId: string,
    event: IGameEvent,
    outcomePublication?: IPendingOutcomePublication,
  ): Promise<unknown>;
  flushPendingWrites(): Promise<void>;
  getEventsForMatch(matchId: string): Promise<IGameEvent[]>;
  getLastSequence(matchId: string): Promise<number | null>;
  getMatchMetadata(matchId: string): Promise<
    | {
        readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
        readonly campaignLaunch?: ICampaignLaunchRecord;
        readonly playedLaunch?: ICampaignLaunchRecord;
      }
    | undefined
  >;
  upsertMatchMetadata(metadata: {
    readonly matchId: string;
    readonly status?: 'active' | 'completed';
    readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
    readonly watched?: true;
    readonly campaignLaunch?: ICampaignLaunchRecord;
    readonly linkConfirmed?: boolean;
    readonly playedLaunch?: ICampaignLaunchRecord;
  }): Promise<unknown>;
  markMatchCompleted(matchId: string, completedAt?: string): Promise<unknown>;
  getOutcomePublication(
    matchId: string,
    terminalEventId: string,
  ): Promise<IOutcomePublicationRecord | undefined>;
  acknowledgeOutcomePublication(
    matchId: string,
    terminalEventId: string,
  ): Promise<void>;
}

interface IInteractiveSessionHost {
  readonly matchLog: IInteractiveMatchLog;
  readonly showError: (message: string) => void;
}

let host: IInteractiveSessionHost | undefined;

export function setInteractiveSessionHost(next: IInteractiveSessionHost): void {
  host = next;
}

export function getInteractiveSessionHost():
  | IInteractiveSessionHost
  | undefined {
  return host;
}

/** The app's match log, for a caller that named no storage of its own. */
export function requireHostMatchLog(): IInteractiveMatchLog {
  if (!host) throw new Error('No match log was passed to the battle engine');
  return host.matchLog;
}

/** Saves one event, and marks the match completed once its last one is in. */
export function persistMatchEvent(
  matchId: string,
  event: IGameEvent,
  storage: Pick<IInteractiveMatchLog, 'appendEvent'> &
    Partial<Pick<IInteractiveMatchLog, 'markMatchCompleted'>>,
  outcomePublication?: IPendingOutcomePublication,
): Promise<unknown> {
  const append =
    outcomePublication === undefined
      ? storage.appendEvent(matchId, event)
      : storage.appendEvent(matchId, event, outcomePublication);
  return append.then(() => {
    if (event.type !== GameEventType.GameEnded) return;
    return storage.markMatchCompleted?.(matchId, event.timestamp);
  });
}
