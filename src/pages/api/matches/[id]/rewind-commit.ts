/**
 * /api/matches/[id]/rewind-commit — perform the approved GM rewind
 * (add-authoritative-history-branches; umbrella 13.5, seam 3b-iv-b).
 *
 * POST returns `GmCombatRewindCommitResult` VERBATIM. No envelope: both
 * arms already carry `kind`. Status carries the class, body the answer:
 *
 *   200  committed (plus `rebuildPending: true` when the commit stands
 *        but the live host could not be rebuilt yet — M-H4). A private
 *        reason that could not be stored is logged, never a 500 (D-2a).
 *   403  gm-role-required / actor-mismatch / state-not-owned
 *   404  no authoritative history
 *   409  every other typed refusal, including the three commit-only
 *        members (candidate-verification-failed, generation-exhausted,
 *        correction-lease-held)
 *
 * Transport `{ error }` is only for 400 / 401 / 405 / 500 — the same
 * split the preview route already taught clients: `kind` present means
 * domain, absent means transport.
 *
 * Replacement events are REFUSED, never stripped. A client that sent
 * them and got a commit back would believe they had been applied.
 *
 * "GM" here means the match's current host (finding #55). The viewer is
 * branded first; the role is then derived from `meta.hostPlayerId`.
 * The actor is the branded principal, never a body field.
 *
 * `nowIso` is handed over HERE. The history module must not touch the clock.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IMatchJournalEnvelope } from '@/lib/multiplayer/server/MatchStreamJournalMirror';
import type { IRewindRebuildRequest } from '@/lib/multiplayer/server/ServerMatchHostRewindRebuild';
import type { IGmAuthorityContext } from '@/types/interventions';

import { HostAsGmMembershipSource } from '@/api-routes/hostAsGmMembershipSource';
import {
  buildGmCombatRewindCommitDeps,
  isRewindCommitBody,
  REWIND_COMMIT_REASON,
} from '@/api-routes/rewindCommitDeps';
import { readEffectiveRevision } from '@/api-routes/rewindPreviewRouteSupport';
import {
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
  isAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  authorizeHumanAction,
  HumanActionAuthorizationError,
} from '@/lib/multiplayer/server/authorization/HumanActionAuthorizationGate';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { rewindHostRefusal } from '@/lib/multiplayer/server/history/CombatRewindBoundary';
import { commitGmCombatRewind } from '@/lib/multiplayer/server/history/GmCombatRewindCommit';
import { matchStreamRef } from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { GmPrivatePreviewRecordWriter } from '@/lib/multiplayer/server/history/GmPrivatePreviewRecordWriter';
import { matchJournalBranchSegmentReader } from '@/lib/multiplayer/server/history/matchJournalBranchSegmentReader';
import { rewindViewers } from '@/lib/multiplayer/server/history/rewindViewerProbe';
import {
  isMatchNotFound,
  type IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

/**
 * Rebuild the live host on the activated branch. True means the commit
 * stands but the host still serves the superseded session: it retries
 * on its next command or join, and a restart folds the branch on boot.
 * Look up only — never getOrCreate. An empty registry, or a host that
 * already closed, means nobody is connected; MatchRecovery folds this
 * branch on boot.
 */
async function rebuildLiveHost(
  matchId: string,
  input: IRewindRebuildRequest,
): Promise<boolean> {
  const liveHost = getMatchHostRegistry().get(matchId);
  // Completion closes a host without dropping it from the registry.
  if (liveHost === null || liveHost.isClosed()) return false;
  try {
    await liveHost.rebuildFromActivatedBranch(input);
    return false;
  } catch (error) {
    logger.error(
      '[rewind-commit] live rebuild failed after commit; the host retries it',
      error,
    );
    return liveHost.servedBranchId() !== input.branchId;
  }
}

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
  if (!isRewindCommitBody(body)) {
    res.status(400).json({
      error:
        typeof body === 'object' && body !== null && 'reason' in body
          ? 'missing or invalid request body (including reason)'
          : 'missing or invalid request body',
    });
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

    const membership = new MatchSeatMembershipSource(store);
    const viewer = await authorizeHumanAction(
      new AuthorizedViewerResolver(membership),
      auth.playerId,
      matchId,
      { kind: 'branch', streamType: 'match', streamId: matchId },
    );
    // Brand recheck is the authorization. Property reads are not.
    if (!isAuthorizedViewer(viewer)) {
      refused(res, 403, {
        kind: 'refused',
        reason: 'state-not-owned',
        detail: 'command refused: no-viewer',
      });
      return;
    }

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
    const priorHeadRevision =
      head === null ? 0 : readEffectiveRevision(stream, head.branchId);

    const authority: IGmAuthorityContext = {
      actorId: viewer.principalId,
      role: viewer.principalId === meta.hostPlayerId ? 'gm' : 'player',
      gameId: matchId,
      ownedStateRefs: [`game:${matchId}`],
    };

    // Before the correction holds the stream: folding can take a while, and a
    // command that lands meanwhile makes the named head stale.
    const { probe } = await rewindViewers({
      meta,
      branches,
      reader: matchJournalBranchSegmentReader(
        new SQLiteEventJournal<IMatchJournalEnvelope>(
          getSQLiteService().getDatabase(),
          nowIso,
        ),
      ),
      stream,
      head: head && { branchId: head.branchId, revision: priorHeadRevision },
      targetRevision: body.targetRevision,
    });
    const result = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta,
        priorHeadRevision,
        probe,
        nowIso,
      }),
      authority,
      {
        matchId,
        ...body,
        actor: viewer.principalId,
        reason: REWIND_COMMIT_REASON,
      },
    );

    if (result.kind === 'committed') {
      // Rebuild BEFORE the reason writer: the commit is already durable,
      // so a later throw must not leave the live host on the superseded
      // session (M-H4).
      const rebuildPending = await rebuildLiveHost(matchId, {
        branchId: result.activatedBranchId,
        effectiveRevision: body.targetRevision,
        effectiveGeneration: result.effectiveGeneration,
      });
      if (body.reason !== undefined) {
        // The commit is durable, so a failed private-reason write is
        // logged, not a 500 for a rewind that stands (D-2a).
        try {
          const writer = new GmPrivatePreviewRecordWriter(
            new SQLitePrivateRecordRepository(getSQLiteService().getDatabase()),
          );
          await writer.store({
            resolver: new AuthorizedViewerResolver(
              new HostAsGmMembershipSource(membership, meta.hostPlayerId),
            ),
            principalId: viewer.principalId,
            campaignSessionId: matchId,
            commandId: null,
            createdAt: new Date().toISOString(),
            privateReason: body.reason,
          });
        } catch (error) {
          logger.error(
            '[rewind-commit] private reason was not stored after commit; the rewind stands',
            error,
          );
        }
      }
      res
        .status(200)
        .json(rebuildPending ? { ...result, rebuildPending: true } : result);
      return;
    }
    refused(res, statusForRefusal(result.reason), result);
  } catch (error) {
    // A refused brand is a 403, not a fault. The module is not called.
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
    sendCaughtApiError(res, error, 'rewind commit failed');
  }
}
