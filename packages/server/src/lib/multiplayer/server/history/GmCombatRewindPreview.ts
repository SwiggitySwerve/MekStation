/**
 * What a rewind of this match to revision N would invalidate, for the GM to
 * approve. Reads only: no candidate row is written, sealed or activated. It
 * compares with `deriveImpactBetween`, as sealing does, so preview and
 * activation cannot disagree. Truncation only: the route refuses replacement
 * events.
 *
 * A combat outcome comes from the match's final state, so once a campaign has
 * received it no revision can be rewound. `CombatRewindBoundary` decides that
 * from the match store and the campaign inbox (legacy deliveries by match id).
 */

import type Database from 'better-sqlite3';

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IBranchSegmentReader } from '@/lib/events/journal/EventHistoryBranchResolver';
import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IActiveBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import type {
  GmCombatRewindPreviewRefusal,
  GmCombatRewindPreviewResult,
} from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { ISideLearned } from '@/types/gameplay/FogRewind';
import type { IGmAuthorityContext } from '@/types/interventions';

import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import {
  readActiveBranchHead,
  validateExpectedBranchHead,
} from '@/lib/events/journal/EventHistoryExpectedHead';
import {
  deriveImpactBetween,
  readStaleCheckpoints,
} from '@/lib/events/journal/EventHistoryImpactDerivation';
import { evaluateGmInterventionAuthority } from '@/lib/interventions/GmInterventionAuthority';

import {
  type IRewindMatchReaders,
  readRewindBoundary,
  rewindBoundaryRefusal,
} from './CombatRewindBoundary';
import { splitsAnOrder } from './gmRewindPoints';

/** The stream a match's authoritative history lives on. */
export function matchStreamRef(matchId: string): IEventHistoryStreamRef {
  return { streamType: 'match', streamId: matchId };
}

/**
 * Whether a rewind to `targetRevision` asks for more than the branch holds:
 * a revision below the branch's base, or below 1, the first recorded one.
 */
function isBelowRewindFloor(
  targetRevision: number,
  baseRevision: number,
): boolean {
  return targetRevision < Math.max(1, baseRevision);
}

export interface IGmCombatRewindPreviewRequest {
  readonly matchId: string;
  readonly targetRevision: number;
  readonly expectedBranchId: string;
  readonly expectedRevision: number;
  readonly expectedDigest: string;
  readonly expectedGeneration: number;
}

export interface IGmCombatRewindPreviewDeps extends IRewindMatchReaders {
  /** `SQLiteService`'s database: branches, leases, checkpoints, inbox. */
  readonly db: Database.Database;
  readonly branches: SQLiteEventHistoryBranchStore;
  readonly reader: IBranchSegmentReader<IProjectableBranchEvent>;
  /** The journal revision the prior effective head answers at. */
  readonly priorHeadRevision: number;
  readonly viewerIds: readonly string[];
  readonly probe: IViewerProjectionProbe;
  /** With hidden information: what each side learned after the target. */
  readonly learned?: readonly ISideLearned[];
}

type IRewindRefusal = Extract<GmCombatRewindPreviewResult, { kind: 'refused' }>;

function refuse(
  reason: GmCombatRewindPreviewRefusal,
  detail: string,
): IRewindRefusal {
  return Object.freeze({ kind: 'refused', reason, detail });
}

/** Why `actorId` may not take this match back as its GM, or null. */
export function rewindAuthorityRefusal(
  authority: IGmAuthorityContext,
  actorId: string,
  matchId: string,
): IRewindRefusal | null {
  const decision = evaluateGmInterventionAuthority(authority, {
    domain: 'combat',
    kind: 'undo',
    actorId,
    targetRefs: [`game:${matchId}`],
  });
  return decision.status === 'rejected'
    ? refuse(decision.code as GmCombatRewindPreviewRefusal, decision.reason)
    : null;
}

/** Refuses a match whose stream has no effective head, or null. */
export function missingHistoryRefusal(
  branches: SQLiteEventHistoryBranchStore,
  matchId: string,
): IRewindRefusal | null {
  return branches.readEffectiveHead(matchStreamRef(matchId)) === null
    ? refuse(
        'no-authoritative-history',
        `Match '${matchId}' has no authoritative history to rewind; nothing has been recorded against its stream`,
      )
    : null;
}

/**
 * The head a rewind to `targetRevision` would replace, or why that target is
 * refused: not below the head, below its branch's base, or inside an order.
 */
export function readRewindTarget(
  deps: Pick<
    IGmCombatRewindPreviewDeps,
    'db' | 'branches' | 'priorHeadRevision'
  >,
  matchId: string,
  targetRevision: number,
): IActiveBranchHead | IRewindRefusal {
  const stream = matchStreamRef(matchId);
  const priorHead = readActiveBranchHead(
    deps.branches,
    stream,
    deps.priorHeadRevision,
  );
  if (targetRevision >= deps.priorHeadRevision) {
    return refuse(
      'rewind-target-above-head',
      `Revision ${targetRevision} is not below the head at ${deps.priorHeadRevision}; there is nothing to take back`,
    );
  }
  const branch = deps.branches.requireBranch(stream, priorHead.branchId);
  if (isBelowRewindFloor(targetRevision, branch.baseRevision)) {
    return refuse(
      'rewind-target-below-branch-base',
      `Revision ${targetRevision} precedes branch '${branch.branchId}' base revision ${branch.baseRevision}`,
    );
  }
  if (
    splitsAnOrder(
      deps.db,
      deps.branches,
      stream,
      branch.branchId,
      targetRevision,
    )
  ) {
    return refuse(
      'rewind-target-inside-order',
      `Revision ${targetRevision} lies inside an order`,
    );
  }
  return priorHead;
}

/**
 * Derive what a rewind to `targetRevision` would invalidate. Reads only. The
 * caller is authorized before the probe can run, so a refused caller learns no
 * impact, and the campaign boundary is asked before the expected head, so a GM
 * holding a stale head is still told the real reason.
 */
export async function previewGmCombatRewind(
  deps: IGmCombatRewindPreviewDeps,
  authority: IGmAuthorityContext,
  request: IGmCombatRewindPreviewRequest,
): Promise<GmCombatRewindPreviewResult> {
  // The actor comes from the authority context, never from the request.
  const denied = rewindAuthorityRefusal(
    authority,
    authority.actorId,
    request.matchId,
  );
  if (denied) return denied;

  const stream = matchStreamRef(request.matchId);

  const rebuilding = readDurableStreamRebuild(stream);
  if (rebuilding !== null) {
    return refuse(
      'PROJECTION_REBUILDING',
      `Another correction is rebuilding this history; ${rebuilding.action}`,
    );
  }

  const refusal = rewindBoundaryRefusal(
    deps.db,
    await readRewindBoundary(deps, request.matchId, authority.actorId),
  );
  if (refusal) return refusal;

  // Asked before the expected head, whose validation throws on a missing one.
  const missing = missingHistoryRefusal(deps.branches, request.matchId);
  if (missing) return missing;

  const verdict = validateExpectedBranchHead(
    deps.branches,
    stream,
    deps.priorHeadRevision,
    {
      branchId: request.expectedBranchId,
      revision: request.expectedRevision,
      effectiveGeneration: request.expectedGeneration,
    },
  );
  if (verdict.kind === 'refused') {
    return refuse(
      verdict.code,
      `The named head is ${verdict.code}; resync to the active head first`,
    );
  }

  const priorHead = readRewindTarget(
    deps,
    request.matchId,
    request.targetRevision,
  );
  if ('kind' in priorHead) return priorHead;

  const priorEvents = await materializeBranchPath(
    deps.reader,
    resolveBranchPath(
      deps.branches,
      stream,
      priorHead.branchId,
      deps.priorHeadRevision,
    ),
  );
  const truncatedEvents = await materializeBranchPath(
    deps.reader,
    resolveBranchPath(
      deps.branches,
      stream,
      priorHead.branchId,
      request.targetRevision,
    ),
  );

  const derived = deriveImpactBetween({
    priorEvents,
    candidateEvents: truncatedEvents,
    viewerIds: deps.viewerIds,
    probe: deps.probe,
    baseRevision: request.targetRevision,
    checkpoints: readStaleCheckpoints(deps.db, stream, request.targetRevision),
  });

  return Object.freeze({
    kind: 'preview',
    matchId: request.matchId,
    targetRevision: request.targetRevision,
    priorHead,
    changedViewerIds: derived.changedViewerIds,
    entries: derived.entries,
    ...(deps.learned ? { learned: deps.learned } : {}),
  });
}
