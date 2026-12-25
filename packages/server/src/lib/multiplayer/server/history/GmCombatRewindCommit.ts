/**
 * The COMMIT half of a GM combat rewind
 * (add-authoritative-history-branches; umbrella 13.5, seam 3b-iv-a).
 *
 * Preview answered "what would break?". This module does the correction:
 * fence the stream, cut a candidate at the approved target, prove it,
 * seal the blast radius, and activate. The route (3b-iv-b) authorizes
 * the caller and wires the same deps shape the preview route already
 * uses; this file never opens a database of its own.
 *
 * ORDER IS THE CONTRACT. A delivered campaign receipt is asked BEFORE
 * any write because presence is the whole 13.4 rule - once a campaign
 * spent the outcome, no combat-only truncation can unmake that spend,
 * and a lease or branch written first would have to be cleaned up for
 * a rewind that was never allowed. The lease opens the rebuild window
 * the shipped 14.3 gate already watches (`refuseDuringHistoryRebuild`
 * via `readMatchStreamRebuild`); this module adds no second gate. The
 * lease is released in `finally` so every refusal reopens the stream
 * the same way a successful activation does.
 *
 * REWIND IS TRUNCATION ONLY. The candidate is cut at `targetRevision`
 * (`baseRevision` on the build request), not at the fenced head - a
 * cut at the head would replay history forward and leave nothing taken
 * back. Replacement events wait for their own journal change.
 *
 * GM here means the match's current host (finding #55), the same
 * identity the preview module re-checks through
 * `evaluateGmInterventionAuthority`.
 */

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IHeldCorrectionLease } from '@/lib/events/journal/EventHistoryCorrectionLeaseContract';
import type { GmCombatRewindCommitResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { IGmAuthorityContext } from '@/types/interventions';

import { activateCandidateBranch } from '@/lib/events/journal/EventHistoryActivation';
import { resolveBranchPath } from '@/lib/events/journal/EventHistoryBranchResolver';
import { createCorrectionCandidateBranch } from '@/lib/events/journal/EventHistoryCandidateBuild';
import { verifyCandidatePath } from '@/lib/events/journal/EventHistoryCandidateVerification';
import { readActiveBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import { deriveAndSealCandidateImpact } from '@/lib/events/journal/EventHistoryImpactDerivation';
import { evaluateGmInterventionAuthority } from '@/lib/interventions/GmInterventionAuthority';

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
import { matchStreamRef } from './GmCombatRewindPreview';
import { splitsAnOrder } from './gmRewindPoints';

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
  const decision = evaluateGmInterventionAuthority(authority, {
    domain: 'combat',
    kind: 'undo',
    actorId: request.actor,
    targetRefs: [`game:${request.matchId}`],
  });
  if (decision.status === 'rejected') {
    return refuseCommit(decision.code, decision.reason);
  }

  if ('replacementEvents' in request) {
    return refuseCommit(
      'replacement-events-unsupported',
      'This rewind truncates history; replacement events are not yet supported',
    );
  }

  const stream = matchStreamRef(request.matchId);
  const refusal = rewindBoundaryRefusal(
    deps.db,
    await readRewindBoundary(deps, request.matchId),
  );
  if (refusal) return refusal;

  if (deps.branches.readEffectiveHead(stream) === null) {
    return refuseCommit(
      'no-authoritative-history',
      `Match '${request.matchId}' has no authoritative history to rewind; nothing has been recorded against its stream`,
    );
  }

  const priorHead = readActiveBranchHead(
    deps.branches,
    stream,
    deps.priorHeadRevision,
  );
  if (request.targetRevision >= deps.priorHeadRevision) {
    return refuseCommit(
      'rewind-target-above-head',
      `Revision ${request.targetRevision} is not below the head at ${deps.priorHeadRevision}; there is nothing to take back`,
    );
  }
  const parent = deps.branches.requireBranch(stream, priorHead.branchId);
  if (
    request.targetRevision < parent.baseRevision ||
    request.targetRevision < 1
  ) {
    return refuseCommit(
      'rewind-target-below-branch-base',
      `Revision ${request.targetRevision} precedes branch '${parent.branchId}' base revision ${parent.baseRevision}`,
    );
  }
  if (
    splitsAnOrder(
      deps.db,
      deps.branches,
      stream,
      parent.branchId,
      request.targetRevision,
    )
  ) {
    return refuseCommit(
      'rewind-target-inside-order',
      `Revision ${request.targetRevision} lies inside an order`,
    );
  }

  return runCorrection(deps, request, stream);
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
    await deps.onLeaseHeld?.(lease);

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
      blockFailedCandidate(deps, stream, candidate.branchId);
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

    await deps.onLeaseHeld?.(lease);
    // Verification and impact analysis can yield to a terminal command
    // or a campaign delivery. Refresh the match facts, then hold the
    // journal write lock from the final inbox check through activation.
    const boundary = await readRewindBoundary(deps, request.matchId);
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
      blockFailedCandidate(deps, stream, candidate.branchId);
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
      blockFailedCandidate(deps, stream, candidateBranchId);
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

/**
 * M-H4: a candidate this commit built and could not activate is
 * terminal. Blocked while the lease is still held. A failure to block
 * must not replace the refusal or error the caller is owed; the next
 * commit's stranded sweep retries it.
 */
function blockFailedCandidate<TState>(
  deps: IGmCombatRewindCommitDeps<TState>,
  stream: IEventHistoryStreamRef,
  branchId: string,
): void {
  try {
    if (deps.branches.readBranch(stream, branchId)?.status === 'building') {
      deps.branches.transitionBranchStatus(stream, branchId, 'blocked');
    }
  } catch {
    // Left `building`; the next commit's sweep blocks it.
  }
}
