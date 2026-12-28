/**
 * /api/matches/[id]/rewind-preview — what a GM rewind would touch, before
 * anything is touched.
 *
 * POST returns `GmCombatRewindPreviewResult` verbatim; both arms carry `kind`:
 *
 *   200  a preview
 *   403  the caller is not this match's GM
 *   404  no authoritative history for this match (or no such match)
 *   409  every other typed refusal
 *
 * Anything rejected before the preview ran (a malformed body, no sign-in, the
 * wrong method) answers `{ error }` instead: `kind` present means domain,
 * absent means transport.
 *
 * "GM" here means the match's current host (`meta.hostPlayerId`), so a
 * tactical host is the rewind GM. The stored GM review record never leaves
 * the server: a 200 carries only `privateRefs`, opaque handles that
 * `/private-preview` re-authorizes one by one.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IMatchJournalEnvelope } from '@/lib/multiplayer/server/MatchStreamJournalMirror';
import type { IGmAuthorityContext } from '@/types/interventions';

import { HostAsGmMembershipSource } from '@/api-routes/hostAsGmMembershipSource';
import {
  isPreviewBody,
  readEffectiveRevision,
  refused,
  refuseReplacementEvents,
  statusForRefusal,
} from '@/api-routes/rewindPreviewRouteSupport';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { SQLitePrivateRecordRepository } from '@/lib/events/privacy/SQLitePrivateRecordRepository';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  authorizeHumanAction,
  HumanActionAuthorizationError,
} from '@/lib/multiplayer/server/authorization/HumanActionAuthorizationGate';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  rewindHostRefusal,
  rewindMatchReaders,
} from '@/lib/multiplayer/server/history/CombatRewindBoundary';
import {
  matchStreamRef,
  previewGmCombatRewind,
} from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { GmPrivatePreviewRecordWriter } from '@/lib/multiplayer/server/history/GmPrivatePreviewRecordWriter';
import { matchJournalBranchSegmentReader } from '@/lib/multiplayer/server/history/matchJournalBranchSegmentReader';
import {
  rewindViewers,
  viewerIdsFor,
} from '@/lib/multiplayer/server/history/rewindViewerProbe';
import {
  isMatchNotFound,
  type IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { nowIso } from '@/types/multiplayer/Protocol';

/**
 * POST: authorize the host as GM, preview the rewind over the journal's
 * history, store the GM's private preview record, and answer the result
 * verbatim with its status class.
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  const matchId = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid match id',
  );
  if (!matchId) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const body = req.body as unknown;
  if (refuseReplacementEvents(body, res)) return;
  if (!isPreviewBody(body)) {
    res.status(400).json({ error: 'missing or invalid request body' });
    return;
  }

  // Identity BEFORE anything match-specific: an anonymous caller learns
  // only that it must authenticate, never whether the match exists.
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }

  try {
    const store = getDefaultMatchStore();
    let meta: IMatchMeta;
    try {
      meta = await store.getMatchMeta(matchId);
    } catch (error) {
      if (!isMatchNotFound(error)) throw error;
      res.status(404).json({ error: 'unknown match', reason: 'unknown-match' });
      return;
    }

    // The brand is the authorization. A preview is a READ, so it asks
    // for the `branch` stream kind - a `command` request would run the
    // force-scope check and refuse a GM who holds no forces.
    const membership = new MatchSeatMembershipSource(store);
    const viewer = await authorizeHumanAction(
      new AuthorizedViewerResolver(membership),
      auth.playerId,
      matchId,
      { kind: 'branch', streamType: 'match', streamId: matchId },
    );

    // Asked before anything is folded: the answer names hidden things.
    const refusal = rewindHostRefusal(meta, viewer.principalId);
    if (refusal) {
      refused(res, statusForRefusal(refusal.reason), refusal);
      return;
    }

    const stream = matchStreamRef(matchId);
    const branches = new SQLiteEventHistoryBranchStore(
      getSQLiteService().getDatabase(),
    );
    const head = branches.readEffectiveHead(stream);
    // A stream with no effective head gets revision 0 and the MODULE
    // refuses it. Deciding here too would be a second copy of a rule
    // that already has one owner.
    const priorHeadRevision =
      head === null ? 0 : readEffectiveRevision(stream, head.branchId);

    const authority: IGmAuthorityContext = {
      actorId: viewer.principalId,
      role: viewer.principalId === meta.hostPlayerId ? 'gm' : 'player',
      gameId: matchId,
      ownedStateRefs: [`game:${matchId}`],
    };

    const reader = matchJournalBranchSegmentReader(
      new SQLiteEventJournal<IMatchJournalEnvelope>(
        getSQLiteService().getDatabase(),
        nowIso,
      ),
    );
    const viewers = await rewindViewers({
      meta,
      branches,
      reader,
      stream,
      head: head && { branchId: head.branchId, revision: priorHeadRevision },
      targetRevision: body.targetRevision,
    });
    const result = await previewGmCombatRewind(
      {
        db: getSQLiteService().getDatabase(),
        branches,
        reader,
        priorHeadRevision,
        viewerIds: viewerIdsFor(meta),
        ...viewers,
        ...rewindMatchReaders(store),
      },
      authority,
      { matchId, ...body },
    );

    if (result.kind === 'preview') {
      // Record after the consult so a 403/404/409 leaves no row, and
      // so the preview module itself never writes.
      const writer = new GmPrivatePreviewRecordWriter(
        new SQLitePrivateRecordRepository(getSQLiteService().getDatabase()),
      );
      const stored = await writer.store({
        resolver: new AuthorizedViewerResolver(
          new HostAsGmMembershipSource(membership, meta.hostPlayerId),
        ),
        principalId: viewer.principalId,
        campaignSessionId: matchId,
        commandId: null,
        createdAt: nowIso(),
        preview: {
          actorId: viewer.principalId,
          stream,
          branchId: result.priorHead.branchId,
          targetRevision: result.targetRevision,
          entries: result.entries,
          changedViewerIds: result.changedViewerIds,
        },
        derivedSummary: `GM rewind preview to revision ${String(result.targetRevision)}`,
      });
      // OPAQUE HANDLES, NEVER CONTENT. This body already goes only to
      // the authenticated GM that caused the write; the refs let that GM
      // read its own draft back through /private-preview, which
      // re-authorizes every one of them. A refusal arm returns before
      // here, so a refused caller receives no handle and wrote no row.
      res.status(200).json({
        ...result,
        privateRefs: {
          ...(stored.preview === undefined
            ? {}
            : { preview: stored.preview.opaqueRef }),
          ...(stored.reason === undefined
            ? {}
            : { reason: stored.reason.opaqueRef }),
        },
      });
      return;
    }
    refused(res, statusForRefusal(result.reason), result);
  } catch (error) {
    // A refused brand is a 403, not a fault: the caller is authenticated
    // but is not an active human member of this match. The message stays
    // the gate's constant, id-free one so a refusal cannot be used to
    // probe which matches exist.
    if (
      error instanceof HumanActionAuthorizationError ||
      error instanceof AuthorizedViewerError
    ) {
      refused(res, 403, {
        kind: 'refused',
        reason: 'state-not-owned',
        detail: `command refused: ${error.code}`,
      });
      return;
    }
    sendCaughtApiError(res, error, 'rewind preview failed');
  }
}
