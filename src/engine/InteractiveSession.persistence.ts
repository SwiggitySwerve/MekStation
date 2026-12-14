import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';

import { toast } from '@/components/shared/Toast';
import {
  gateReplaySurfaceHistory,
  type IReplaySurfaceBlockedEvent,
  type IReplaySurfaceReport,
} from '@/lib/events/replay/ReplaySurfaceGate';
import {
  matchLogStorage,
  type MatchLogStorage,
} from '@/lib/p2p/matchLogStorage';
import {
  GameEventType,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { ReplayFidelityVersionError } from '@/types/gameplay/ReplayFidelityVersion';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { logger } from '@/utils/logger';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import {
  getSessionTerminalEvent,
  type IPendingOutcomePublication,
  type IOutcomePublicationRecord,
  type IOutcomePublicationStorage,
} from './combatOutcomeJournal';

export type OutcomePublicationStorage = IOutcomePublicationStorage;

export async function loadSessionOutcomePublication(
  session: IGameSession,
  storage: OutcomePublicationStorage = matchLogStorage,
): Promise<IOutcomePublicationRecord | undefined> {
  const terminal = getSessionTerminalEvent(session);
  if (!terminal) return undefined;
  if (
    storage === matchLogStorage &&
    (typeof window === 'undefined' ||
      typeof globalThis.indexedDB === 'undefined')
  )
    return undefined;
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
  if (
    storage === matchLogStorage &&
    (typeof window === 'undefined' ||
      typeof globalThis.indexedDB === 'undefined')
  )
    return;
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

export class InteractiveSessionLaunchPersistenceError extends Error {
  constructor(readonly originalError?: unknown) {
    super(INTERACTIVE_SESSION_LAUNCH_STORAGE_UNAVAILABLE_MESSAGE);
    this.name = 'InteractiveSessionLaunchPersistenceError';
  }
}

export type MatchLogHydrationStorage = Pick<
  MatchLogStorage,
  'getEventsForMatch'
> &
  Partial<
    Pick<
      MatchLogStorage,
      | 'getLastSequence'
      | 'getMatchMetadata'
      | 'getOutcomePublication'
      | 'acknowledgeOutcomePublication'
    >
  >;

type InteractiveLaunchRecoveryStorage = Pick<
  MatchLogStorage,
  'appendEvent' | 'flushPendingWrites' | 'upsertMatchMetadata'
>;

export async function persistInteractiveLaunchRecoveryLog(
  session: IGameSession,
  storage: InteractiveLaunchRecoveryStorage = matchLogStorage,
  assignedCatalogUnits?: readonly IAssignedCatalogUnit[],
): Promise<void> {
  const matchId = session.matchId ?? session.id;
  const writes: Promise<unknown>[] = [];
  try {
    // Do not expose recoverable events without the construction they require.
    if (assignedCatalogUnits?.length)
      await storage.upsertMatchMetadata({ matchId, assignedCatalogUnits });
    for (const event of session.events) {
      writes.push(storage.appendEvent(matchId, event));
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
  storage: MatchLogHydrationStorage = matchLogStorage,
): Promise<IGameSession> {
  const events = await storage.getEventsForMatch(matchId);
  const session = hydrateGameSessionFromEvents(matchId, events);

  await reportTailDivergenceIfNeeded(matchId, session, storage);

  return session;
}

export async function hydrateRecoverableSessionFromMatchLog(
  matchId: string,
  storage: MatchLogHydrationStorage = matchLogStorage,
): Promise<IGameSession> {
  const { session } = await hydrateRecoverableSessionWithReport(
    matchId,
    storage,
  );
  return session;
}

/**
 * Cold recovery through the registered replay pipeline (replay-safety
 * PR 19A): the stored match-log events are gated as `match-log-idb`
 * object-backed history - legacy attribution, composed baseline
 * schemas, provenance, census projector - BEFORE any game-state
 * hydration. A blocked gate throws the typed corrupt error carrying
 * the gate evidence and hydrates NOTHING (no partial baseline); the
 * snapshot derivation downstream (`createRecoveredGridFromSession`,
 * `fromSessionAsync`) therefore only ever consumes gated history. The
 * returned report carries the surface identity septet that must match
 * the Replay Library's report for the same history.
 */
export async function hydrateRecoverableSessionWithReport(
  matchId: string,
  storage: MatchLogHydrationStorage = matchLogStorage,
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
  const memoryTailSequence =
    session.events.length === 0
      ? null
      : session.events[session.events.length - 1].sequence;
  if (diskTailSequence !== memoryTailSequence) {
    showMatchLogDivergenceToast();
  }
}

export function showMatchLogDivergenceToast(): void {
  toast({
    message: MATCH_LOG_DIVERGENCE_MESSAGE,
    variant: 'error',
  });
}

export function reportMatchLogDivergence(error: unknown): void {
  logger.error(MATCH_LOG_DIVERGENCE_MESSAGE, error);
  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
    const testConsole = Reflect.get(globalThis, 'console') as Pick<
      Console,
      'error'
    >;
    testConsole.error(MATCH_LOG_DIVERGENCE_MESSAGE, error);
  }
  showMatchLogDivergenceToast();
}
