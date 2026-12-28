/**
 * The COMMIT half of a GM combat rewind. A campaign receipt is asked for
 * before any write. The candidate is cut at the target, not at the head, so
 * history is only truncated. The lease opens the rebuild window other
 * commands watch and is always released. This file opens no database.
 */

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IHeldCorrectionLease } from '@/lib/events/journal/EventHistoryCorrectionLeaseContract';
import type { GmCombatRewindCommitResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { IGmAuthorityContext } from '@/types/interventions';

import { activateCandidateBranch } from '@/lib/events/journal/EventHistoryActivation';
import { resolveBranchPath } from '@/lib/events/journal/EventHistoryBranchResolver';
import {
  blockBuildingBranch,
  createCorrectionCandidateBranch,
} from '@/lib/events/journal/EventHistoryCandidateBuild';
import { verifyCandidatePath } from '@/lib/events/journal/EventHistoryCandidateVerification';
import { deriveAndSealCandidateImpact } from '@/lib/events/journal/EventHistoryImpactDerivation';

import {
  readRewindBoundary,
  rewindBoundaryRefusal,
} from './CombatRewindBoundary';
import {
  mapCommitCaught,
  refuseCommit,
  type IGmCombatRewindCommitDeps,
  type IGmCombatRewindCommitRequest,
} from './GmCombatRewindCommitTypes';
import {
  matchStreamRef,
  missingHistoryRefusal,
  readRewindTarget,
  rewindAuthorityRefusal,
} from './GmCombatRewindPreview';

export {
  type IGmCombatRewindCommitDeps,
  type IGmCombatRewindCommitRequest,
} from './GmCombatRewindCommitTypes';

const DEFAULT_LEASE_TTL_MS = 30_000;

/**
 * Perform the approved rewind. Authorization of the HTTP caller is the
 * route's job; the actor/GM check below is the same domain re-check the
 * preview runs so a direct caller cannot skip it.
 */
export async function commitGmCombatRewind<TState>(
  deps: IGmCombatRewindCommitDeps<TState>,
  authority: IGmAuthorityContext,
  request: IGmCombatRewindCommitRequest,
): Promise<GmCombatRewindCommitResult> {
  const denied = rewindAuthorityRefusal(
    authority,
    request.actor,
    request.matchId,
  );
  if (denied) return denied;

  const refusal = rewindBoundaryRefusal(
    deps.db,
    await readRewindBoundary(deps, request.matchId, request.actor),
  );
  if (refusal) return refusal;

  const missing = missingHistoryRefusal(deps.branches, request.matchId);
  if (missing) return missing;

  const target = readRewindTarget(
    deps,
    request.matchId,
    request.targetRevision,
  );
  if ('kind' in target) return target;

  return runCorrection(deps, request, matchStreamRef(request.matchId));
}

/**
 * The mutating half. Isolated so a receipt or target refusal never
 * reaches acquire - those paths must leave storage byte-identical.
 */
async function runCorrection<TState>(
  deps: IGmCombatRewindCommitDeps<TState>,
  request: IGmCombatRewindCommitRequest,
  stream: IEventHistoryStreamRef,
): Promise<GmCombatRewindCommitResult> {
  let held: IHeldCorrectionLease | null = null;
  let candidateBranchId: string | null = null;
  try {
    const lease = deps.leases.acquireCorrectionLease({
      ...stream,
      owner: deps.owner,
      actor: request.actor,
      reason: request.reason,
      ttlMs: deps.ttlMs ?? DEFAULT_LEASE_TTL_MS,
      expectedBranchId: request.expectedBranchId,
      expectedRevision: request.expectedRevision,
      expectedDigest: request.expectedDigest,
      expectedGeneration: request.expectedGeneration,
    });
    held = {
      leaseId: lease.leaseId,
      owner: lease.owner,
      fencingEpoch: lease.fencingEpoch,
    };
    blockStrandedCandidates(deps, stream);

    const now = deps.nowIso();
    const candidate = createCorrectionCandidateBranch(deps.db, deps.leases, {
      ...stream,
      ...held,
      baseRevision: request.targetRevision,
      createdAt: now,
    });
    candidateBranchId = candidate.branchId;

    try {
      await verifyCandidatePath(
        deps.reader,
        resolveBranchPath(
          deps.branches,
          stream,
          candidate.branchId,
          candidate.baseRevision,
        ),
        deps.verification,
      );
    } catch (error) {
      blockBuildingBranch(deps.branches, stream, candidate.branchId);
      return refuseCommit(
        'candidate-verification-failed',
        error instanceof Error
          ? error.message
          : 'The candidate path would not reproduce',
      );
    }

    await deriveAndSealCandidateImpact(deps.db, deps.branches, deps.reader, {
      stream,
      candidateBranchId: candidate.branchId,
      priorHeadRevision: deps.priorHeadRevision,
      viewerIds: deps.viewerIds,
      probe: deps.probe,
      derivedAt: now,
      verification: deps.verification,
    });

    // Verification and impact analysis can yield to a terminal command,
    // a campaign delivery or a change of host or seats. Refresh the match
    // facts, then hold the journal write lock from the final inbox check
    // through activation.
    const boundary = await readRewindBoundary(
      deps,
      request.matchId,
      request.actor,
    );
    const fence = held;
    const activated = deps.db
      .transaction(() => {
        const refusal = rewindBoundaryRefusal(deps.db, boundary);
        if (refusal) return refusal;
        return activateCandidateBranch(
          deps.db,
          deps.branches,
          deps.leases,
          deps.manifests,
          {
            stream,
            candidateBranchId: candidate.branchId,
            held: fence,
            reason: request.reason,
            activatedAt: now,
          },
        );
      })
      .immediate();
    if ('kind' in activated) {
      blockBuildingBranch(deps.branches, stream, candidate.branchId);
      return activated;
    }

    return Object.freeze({
      kind: 'committed',
      matchId: request.matchId,
      activatedBranchId: activated.branchId,
      priorBranchId: activated.supersededBranchId,
      effectiveGeneration: activated.effectiveGeneration,
      invalidations: activated.invalidations,
    });
  } catch (error) {
    if (candidateBranchId !== null) {
      blockBuildingBranch(deps.branches, stream, candidateBranchId);
    }
    return mapCommitCaught(error);
  } finally {
    if (held !== null) {
      try {
        deps.leases.releaseCorrectionLease(stream, {
          leaseId: held.leaseId,
          owner: held.owner,
        });
      } catch {
        // Already released or taken over: the stream is open or fenced
        // by its new owner. Swallow so the domain result is what returns.
      }
    }
  }
}

/**
 * M-H4: under a freshly acquired lease, no earlier `building` candidate
 * on this stream can still be authorized — the partial unique index
 * allows one active lease, and it is ours. Block them so an abandoned
 * correction stops sitting in limbo. Runs before this commit builds its
 * own candidate, so that one is never swept.
 */
function blockStrandedCandidates<TState>(
  deps: IGmCombatRewindCommitDeps<TState>,
  stream: IEventHistoryStreamRef,
): void {
  for (const branch of deps.branches.listBranches(stream)) {
    if (branch.status === 'building') {
      deps.branches.transitionBranchStatus(stream, branch.branchId, 'blocked');
    }
  }
}
