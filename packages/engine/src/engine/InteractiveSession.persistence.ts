import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { ICampaignLaunchRecord } from '@/types/campaign/BattleUnitManifest';

import {
  gateReplaySurfaceHistory,
  type IReplaySurfaceBlockedEvent,
  type IReplaySurfaceReport,
} from '@/lib/events/replay/ReplaySurfaceGate';
import {
  GameEventType,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { ReplayFidelityVersionError } from '@/types/gameplay/ReplayFidelityVersion';
import { getBrowserPage, hasIndexedDB } from '@/utils/browserPage';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { logger } from '@/utils/logger';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import {
  createPendingOutcomePublication,
  getSessionTerminalEvent,
  type IPendingOutcomePublication,
  type IOutcomePublicationRecord,
  type IOutcomePublicationStorage,
} from './combatOutcomeJournal';
import {
  getInteractiveSessionHost,
  requireHostMatchLog,
  type IInteractiveMatchLog,
} from './InteractiveSession.host';

/** Whether `storage` is the app's own match log, outside a browser. */
function isHostLogWithoutBrowser(storage: IOutcomePublicationStorage): boolean {
  return (
    storage === getInteractiveSessionHost()?.matchLog &&
    (getBrowserPage() === undefined || !hasIndexedDB())
  );
}

export async function loadSessionOutcomePublication(
  session: IGameSession,
  storage: IOutcomePublicationStorage | undefined = getInteractiveSessionHost()
    ?.matchLog,
): Promise<IOutcomePublicationRecord | undefined> {
  const terminal = getSessionTerminalEvent(session);
  if (!terminal) return undefined;
  if (!storage || isHostLogWithoutBrowser(storage)) return undefined;
  return storage.getOutcomePublication(
    session.matchId ?? session.id,
    terminal.id,
  );
}

export function persistInteractiveOutcomeAcknowledgement(
  context: IInteractiveSessionRuntimeContext,
  pending: IPendingOutcomePublication,
): void {
  const storage = context.getOutcomePublicationStorage();
  if (!storage || isHostLogWithoutBrowser(storage)) return;
  if (!storage.acknowledgeOutcomePublication) {
    context.outcomeJournal.retry(pending);
    reportMatchLogDivergence(
      new Error(
        'Recovered match storage cannot acknowledge outcome publication',
      ),
    );
    return;
  }
  void storage
    .acknowledgeOutcomePublication(pending.matchId, pending.terminalEventId)
    .catch((error: unknown) => {
      context.outcomeJournal.retry(pending);
      reportMatchLogDivergence(error);
    });
}

export const MATCH_LOG_DIVERGENCE_MESSAGE =
  'Match log save failed — local state may diverge';
export const INTERACTIVE_SESSION_NOT_FOUND_MESSAGE =
  'Match not found or already cleared';
export const INTERACTIVE_SESSION_CORRUPT_MESSAGE =
  'Match log is corrupt and cannot be recovered';
export const INTERACTIVE_SESSION_STORAGE_UNAVAILABLE_MESSAGE =
  'Match could not be recovered because local match storage is unavailable';
export const INTERACTIVE_SESSION_LAUNCH_STORAGE_UNAVAILABLE_MESSAGE =
  'Unable to create a recoverable game session. Check browser storage and try again.';

export class InteractiveSessionRecoveryNotFoundError extends Error {
  constructor(readonly matchId: string) {
    super(INTERACTIVE_SESSION_NOT_FOUND_MESSAGE);
    this.name = 'InteractiveSessionRecoveryNotFoundError';
  }
}

export class InteractiveSessionRecoveryCorruptError extends Error {
  constructor(
    readonly matchId: string,
    readonly originalError?: unknown,
    /** Typed per-event gate evidence when the replay gate blocked. */
    readonly blockedEvents?: readonly IReplaySurfaceBlockedEvent[],
  ) {
    super(INTERACTIVE_SESSION_CORRUPT_MESSAGE);
    this.name = 'InteractiveSessionRecoveryCorruptError';
  }
}

class InteractiveSessionLaunchPersistenceError extends Error {
  constructor(readonly originalError?: unknown) {
    super(INTERACTIVE_SESSION_LAUNCH_STORAGE_UNAVAILABLE_MESSAGE);
    this.name = 'InteractiveSessionLaunchPersistenceError';
  }
}

export type MatchLogHydrationStorage = Pick<
  IInteractiveMatchLog,
  'getEventsForMatch'
> &
  Partial<
    Pick<
      IInteractiveMatchLog,
      | 'getLastSequence'
      | 'getMatchMetadata'
      | 'getOutcomePublication'
      | 'acknowledgeOutcomePublication'
    >
  >;

type InteractiveLaunchRecoveryStorage = Pick<
  IInteractiveMatchLog,
  'appendEvent' | 'flushPendingWrites' | 'upsertMatchMetadata'
>;

export async function persistInteractiveLaunchRecoveryLog(
  session: IGameSession,
  storage: InteractiveLaunchRecoveryStorage = requireHostMatchLog(),
  assignedCatalogUnits?: readonly IAssignedCatalogUnit[],
  /** The computer plays every side. */
  watched?: true,
  /**
   * The campaign the battle is for. The result of one that is over is stored
   * as still owed, in one write with the last event, until that campaign has
   * it, and its link as not confirmed. One still to be played publishes its
   * own result.
   */
  campaignLaunch?: ICampaignLaunchRecord,
): Promise<void> {
  const matchId = session.matchId ?? session.id;
  const writes: Promise<unknown>[] = [];
  try {
    const last = campaignLaunch && getSessionTerminalEvent(session);
    // Do not expose recoverable events without the construction they require,
    // or a watched battle as one to play.
    if (assignedCatalogUnits?.length || watched || campaignLaunch)
      await storage.upsertMatchMetadata({
        matchId,
        ...(assignedCatalogUnits?.length && { assignedCatalogUnits }),
        ...(watched && { watched }),
        ...(campaignLaunch &&
          (last
            ? { campaignLaunch, linkConfirmed: false }
            : { playedLaunch: campaignLaunch })),
      });
    for (const event of session.events) {
      writes.push(
        event === last
          ? storage.appendEvent(
              matchId,
              event,
              createPendingOutcomePublication(matchId, event),
            )
          : storage.appendEvent(matchId, event),
      );
    }
    await storage.flushPendingWrites();
    await Promise.all(writes);
    await storage.upsertMatchMetadata({
      matchId,
      status: getSessionTerminalEvent(session) ? 'completed' : 'active',
    });
  } catch (error) {
    await Promise.allSettled(writes);
    logger.warn('Interactive match recovery seed failed', error);
    throw new InteractiveSessionLaunchPersistenceError(error);
  }
}

export async function hydrateSessionFromMatchLog(
  matchId: string,
  storage: MatchLogHydrationStorage = requireHostMatchLog(),
): Promise<IGameSession> {
  const events = await storage.getEventsForMatch(matchId);
  const session = hydrateGameSessionFromEvents(matchId, events);

  await reportTailDivergenceIfNeeded(matchId, session, storage);

  return session;
}

export async function hydrateRecoverableSessionFromMatchLog(
  matchId: string,
  storage: MatchLogHydrationStorage = requireHostMatchLog(),
): Promise<IGameSession> {
  const { session } = await hydrateRecoverableSessionWithReport(
    matchId,
    storage,
  );
  return session;
}

/**
 * Cold recovery through the registered replay pipeline: the stored match-log
 * events are gated as `match-log-idb` object-backed history - legacy
 * attribution, composed baseline schemas, provenance, census projector - BEFORE
 * any game-state hydration. A blocked gate throws the typed corrupt error
 * carrying the gate evidence and hydrates NOTHING (no partial baseline); the
 * snapshot derivation downstream (`createRecoveredGridFromSession`,
 * `fromSessionAsync`) therefore only ever consumes gated history. The
 * returned report carries the surface identity septet that must match
 * the Replay Library's report for the same history.
 */
export async function hydrateRecoverableSessionWithReport(
  matchId: string,
  storage: MatchLogHydrationStorage = requireHostMatchLog(),
): Promise<{ session: IGameSession; report: IReplaySurfaceReport }> {
  const events = await storage.getEventsForMatch(matchId);
  if (events.length === 0) {
    throw new InteractiveSessionRecoveryNotFoundError(matchId);
  }

  const orderedEvents = [...events].sort((a, b) => a.sequence - b.sequence);
  if (orderedEvents[0]?.type !== GameEventType.GameCreated) {
    throw new InteractiveSessionRecoveryCorruptError(
      matchId,
      new Error('Match log is missing GameCreated'),
    );
  }

  const gated = gateReplaySurfaceHistory(orderedEvents, {
    surfaceId: 'cold-recovery',
    streamId: matchId,
    formatId: 'match-log-idb',
    formatVersion: 2,
  });
  if (gated.kind === 'blocked') {
    if (gated.blockedEvents.some((event) => event.reason === 'reload-required'))
      throw new ReplayFidelityVersionError('reload-required');
    throw new InteractiveSessionRecoveryCorruptError(
      matchId,
      new Error(
        `Replay gate blocked ${gated.blockedEvents.length} event(s): ` +
          gated.blockedEvents
            .slice(0, 3)
            .map(
              (blocked) =>
                `#${blocked.sequence ?? blocked.index} ${blocked.reason}` +
                (blocked.eventType === null ? '' : ` (${blocked.eventType})`),
            )
            .join(', '),
      ),
      gated.blockedEvents,
    );
  }

  try {
    // Hydrate the GATED envelopes, not the raw stored objects: the
    // record replay validated is the record the reducers consume (the
    // JSON image - undefined-valued keys absent, non-finite numbers
    // stored as null, exactly as any byte-backed serialization).
    const session = hydrateGameSessionFromEvents(matchId, [...gated.events]);
    await reportTailDivergenceIfNeeded(matchId, session, storage);
    return { session, report: gated.report };
  } catch (error) {
    throw new InteractiveSessionRecoveryCorruptError(matchId, error);
  }
}

async function reportTailDivergenceIfNeeded(
  matchId: string,
  session: IGameSession,
  storage: MatchLogHydrationStorage,
): Promise<void> {
  if (!storage.getLastSequence) {
    return;
  }

  const diskTailSequence = await storage.getLastSequence(matchId);
  const lastEvent = session.events[session.events.length - 1];
  const memoryTailSequence = lastEvent ? lastEvent.sequence : null;
  if (diskTailSequence !== memoryTailSequence) {
    showMatchLogDivergenceToast();
  }
}

function showMatchLogDivergenceToast(): void {
  getInteractiveSessionHost()?.showError(MATCH_LOG_DIVERGENCE_MESSAGE);
}

export function reportMatchLogDivergence(error: unknown): void {
  logger.error(MATCH_LOG_DIVERGENCE_MESSAGE, error);
  showMatchLogDivergenceToast();
}
