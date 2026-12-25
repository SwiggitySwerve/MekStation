/**
 * A match on the HTTP history chain (`/export`, `/private-preview`): each
 * member gets the recorded events as their screen was told them.
 *
 * - A battle with hidden information is closed to everybody while it runs
 *   (`recordIsClosed`). Its members are told of it in socket frames.
 * - In any other battle every event passes the live wire's own boundary, so an
 *   order that is still sealed, or that only its side is ever told of
 *   (`isSecretOrder`), stays out, and so do hidden mines, their dice and the
 *   authority's numbers. Once the battle is over, no order is kept back.
 * - The digest of the server's state covers what it hides, so it stays there.
 *
 * Whoever cannot be judged gets nothing: an unreadable match, a viewer without
 * a seat or an entry without a match event refuses the whole request.
 * Streams of any other type are the plain projection.
 */

import type {
  IAuthorizedViewer,
  IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IIdentifiedViewerFact,
  IViewerProjectionServiceDeps,
  IViewerProjectionWithIdentities,
} from '@/lib/multiplayer/server/projection/ViewerProjectionService';
import type {
  IViewerProjectionRequest,
  JsonValue,
} from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';
import type { IGameEvent } from '@/types/gameplay';

import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  isAuthorizedViewer,
  mintVerifiedPrincipal,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  FOG_REFUSAL,
  recordIsClosed,
} from '@/lib/multiplayer/server/fogMatchAdmission';
import { createMatchWireSealedChoiceAudienceContext } from '@/lib/multiplayer/server/projection/MatchWireSealedChoices';
import { ViewerProjectionService } from '@/lib/multiplayer/server/projection/ViewerProjectionService';
import {
  VIEWER_PROJECTION_MESSAGES,
  ViewerProjectionError,
} from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';
import { MATCH_WIRE_PUBLICATION_BOUNDARY } from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import { deriveState } from '@/utils/gameplay/gameState';

import { fullRecordConfig, leadsMatch } from '../fogFrames';
import { MATCH_STREAM_TYPE } from '../MatchStreamJournalMirror';

/** The match-store reads this service needs: configuration, seats, events. */
export interface IMatchHistoryMetaReader {
  getMatchMeta(matchId: string): Promise<IMatchMeta>;
  getEvents(matchId: string, fromSeq?: number): Promise<readonly IGameEvent[]>;
}

export interface IFogAwareMatchProjectionDeps extends IViewerProjectionServiceDeps {
  readonly matchMeta: IMatchHistoryMetaReader;
  /**
   * Durable seat membership - the source the live wire resolves viewers
   * from. Never a GM-remapping wrapper: the private-preview route brands the
   * host `gm` to read their own private records, and that must not open the
   * orders the live wire keeps from the same host.
   */
  readonly seatMembership: IMembershipSource;
}

function projectionFailed(): never {
  throw new ViewerProjectionError(
    'projection-failed',
    VIEWER_PROJECTION_MESSAGES.projectionFailed,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The envelope shape check the live wire relies on: type, game, sequence. */
function isMatchEvent(value: unknown): value is IGameEvent {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    typeof value['gameId'] === 'string' &&
    typeof value['sequence'] === 'number'
  );
}

/** The match event inside a mirrored `IMatchJournalEnvelope`, or refuse. */
function matchEventOf(payload: unknown): IGameEvent {
  if (!isRecord(payload)) projectionFailed();
  const event = payload['matchEvent'];
  if (!isMatchEvent(event)) projectionFailed();
  return event;
}

/** The parent's brand-then-scope refusal, with its codes and messages. */
function assertViewerScope(viewer: IAuthorizedViewer, streamId: string): void {
  if (!isAuthorizedViewer(viewer)) {
    throw new ViewerProjectionError(
      'not-a-viewer',
      VIEWER_PROJECTION_MESSAGES.notAViewer,
    );
  }
  if (
    streamId !== viewer.campaignSessionId &&
    (viewer.matchId === null || streamId !== viewer.matchId)
  ) {
    throw new ViewerProjectionError(
      'wrong-session',
      VIEWER_PROJECTION_MESSAGES.wrongSession,
    );
  }
}

/**
 * The history graph's projection service. Identical to its parent for
 * every stream but a `match` stream. Overriding
 * `projectWithIdentities` covers `project()` (export, private-preview)
 * and `projectWithCursor` (history pages) at once; overriding the read
 * keeps the parent's brand, scope and registry checks in front of it.
 */
export class FogAwareMatchProjectionService extends ViewerProjectionService {
  private readonly fogDeps: IFogAwareMatchProjectionDeps;

  public constructor(deps: IFogAwareMatchProjectionDeps) {
    super({ journal: deps.journal, registry: deps.registry });
    this.fogDeps = deps;
  }

  public override async projectWithIdentities(
    viewer: IAuthorizedViewer,
    request: IViewerProjectionRequest,
  ): Promise<IViewerProjectionWithIdentities> {
    // The parent's brand and scope checks run before any match read.
    assertViewerScope(viewer, request.streamId);
    if (request.streamType !== MATCH_STREAM_TYPE)
      return super.projectWithIdentities(viewer, request);
    const meta = await this.matchMeta(request.streamId);
    if (meta === undefined || recordIsClosed(meta)) {
      // Membership precedes fog policy: a non-member learns nothing of fog.
      await this.seatedViewer(viewer, request);
      throw new ViewerProjectionError('projection-failed', FOG_REFUSAL);
    }
    const projected = await super.projectWithIdentities(viewer, request);
    if (projected.identifiedFacts.length === 0) return projected;
    return this.asToldLive(
      projected,
      await this.seatedViewer(viewer, request),
      meta,
    );
  }

  /** The facts this viewer's screen was told, as it was told them. */
  private async asToldLive(
    { projection, identifiedFacts }: IViewerProjectionWithIdentities,
    viewer: IAuthorizedViewer,
    meta: IMatchMeta,
  ): Promise<IViewerProjectionWithIdentities> {
    // Read from the store: a later page has neither the opening nor the
    // events that open an earlier order.
    const events = await this.fogDeps.matchMeta
      .getEvents(projection.streamId, 0)
      .catch(() => projectionFailed());
    const context = createMatchWireSealedChoiceAudienceContext(
      events,
      {
        ...deriveState(projection.streamId, events),
        sideAssignments: meta.sideAssignments,
      },
      Number.MAX_SAFE_INTEGER,
      meta.seats ?? [],
      fullRecordConfig(meta.config),
      (member) => leadsMatch(meta, member),
    );
    const over = meta.status === 'completed';
    const kept: IIdentifiedViewerFact[] = [];
    for (const { fact, projectedEventIdentity } of identifiedFacts) {
      const event = matchEventOf(fact.payload);
      const told = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        viewer,
        {
          kind: 'Event',
          matchId: projection.streamId,
          ts: event.timestamp,
          event,
        },
        over ? { ...context, isSealedChoiceRevealed: () => true } : context,
      );
      if (told.kind === 'failure') throw told.error;
      if (told.kind === 'omit') continue;
      const payload = {
        matchEvent: told.value.event,
        expectedPostStateDigest: null,
      } as JsonValue;
      kept.push(
        Object.freeze({
          fact: Object.freeze({
            ...fact,
            sequenceHint: kept.length + 1,
            payload,
          }),
          projectedEventIdentity,
        }),
      );
    }
    return Object.freeze({
      projection: Object.freeze({
        ...projection,
        facts: Object.freeze(kept.map(({ fact }) => fact)),
      }),
      identifiedFacts: Object.freeze(kept),
    });
  }

  /** The stored match, or undefined (unknown) when unreadable. */
  private async matchMeta(matchId: string): Promise<IMatchMeta | undefined> {
    try {
      return await this.fogDeps.matchMeta.getMatchMeta(matchId);
    } catch {
      return undefined;
    }
  }

  /** This viewer by their durable seat. Refuses one without a current seat. */
  private async seatedViewer(
    viewer: IAuthorizedViewer,
    request: IViewerProjectionRequest,
  ): Promise<IAuthorizedViewer> {
    try {
      return await new AuthorizedViewerResolver(
        this.fogDeps.seatMembership,
      ).resolve(mintVerifiedPrincipal(viewer.principalId), request.streamId);
    } catch (error) {
      if (!(error instanceof AuthorizedViewerError)) projectionFailed();
      throw new ViewerProjectionError(
        'wrong-session',
        VIEWER_PROJECTION_MESSAGES.wrongSession,
      );
    }
  }
}
