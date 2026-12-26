/**
 * In-memory history-branch port.
 *
 * Maps are keyed streamType/streamId/branchId. The default seam refuses
 * createBranch so this adapter cannot mint a second branch until a
 * caller is handed an allowing seam. readEffectiveHead never invents a
 * genesis — a missing head is null.
 */

import type {
  EventHistoryBranchStatus,
  IBranchCreationSeam,
  IEventHistoryBranch,
  IEventHistoryEffectiveHead,
  IEventHistoryStreamRef,
} from '@/lib/events/journal/EventHistoryBranchContract';

import {
  EventHistoryBranchError,
  PRODUCTION_BRANCH_CREATION_SEAM,
  assertBranchCreationPermitted,
  assertBranchFound,
  assertEffectiveHeadFound,
  assertLegalBranchStatusTransition,
  assertResolvableParent,
  assertValidBranchRecord,
} from '@/lib/events/journal/EventHistoryBranchContract';

import type { IEventHistoryBranchPort } from './storeCapabilityPorts';

function streamKey(stream: IEventHistoryStreamRef): string {
  return `${stream.streamType}/${stream.streamId}`;
}

function branchKey(stream: IEventHistoryStreamRef, branchId: string): string {
  return `${streamKey(stream)}/${branchId}`;
}

export class InMemoryHistoryBranchPort implements IEventHistoryBranchPort {
  private readonly branches = new Map<string, IEventHistoryBranch>();
  private readonly heads = new Map<string, IEventHistoryEffectiveHead>();

  public constructor(
    private readonly seam: IBranchCreationSeam = PRODUCTION_BRANCH_CREATION_SEAM,
  ) {}

  public clearBranches(): void {
    this.branches.clear();
    this.heads.clear();
  }

  public readBranch(
    stream: IEventHistoryStreamRef,
    branchId: string,
  ): IEventHistoryBranch | null {
    return this.branches.get(branchKey(stream, branchId)) ?? null;
  }

  public requireBranch(
    stream: IEventHistoryStreamRef,
    branchId: string,
  ): IEventHistoryBranch {
    const branch = this.readBranch(stream, branchId);
    assertBranchFound(branch, stream, branchId);
    return branch;
  }

  public readEffectiveHead(
    stream: IEventHistoryStreamRef,
  ): IEventHistoryEffectiveHead | null {
    return this.heads.get(streamKey(stream)) ?? null;
  }

  public requireEffectiveHead(
    stream: IEventHistoryStreamRef,
  ): IEventHistoryEffectiveHead {
    const head = this.readEffectiveHead(stream);
    assertEffectiveHeadFound(head, stream);
    return head;
  }

  public createBranch(branch: IEventHistoryBranch): void {
    assertBranchCreationPermitted(this.seam);
    assertValidBranchRecord(branch);
    assertResolvableParent(branch, (stream, id) => this.readBranch(stream, id));
    if (branch.status === 'effective') this.assertNoEffectiveBranch(branch);
    const key = branchKey(branch, branch.branchId);
    if (this.branches.has(key)) {
      throw new EventHistoryBranchError(
        'duplicate-branch',
        `A branch already occupies the identity slot '${branch.branchId}'`,
      );
    }
    this.branches.set(key, branch);
    if (branch.status === 'effective')
      this.installHead(branch, branch.createdAt);
  }

  public transitionBranchStatus(
    stream: IEventHistoryStreamRef,
    branchId: string,
    to: EventHistoryBranchStatus,
  ): void {
    const current = this.requireBranch(stream, branchId);
    assertLegalBranchStatusTransition(current.status, to);
    if (to === 'effective') this.assertNoEffectiveBranch(stream);
    const next: IEventHistoryBranch = { ...current, status: to };
    this.branches.set(branchKey(stream, branchId), next);
    if (to === 'effective') this.installHead(next, new Date().toISOString());
    if (current.status === 'effective' && to !== 'effective') {
      this.heads.delete(streamKey(stream));
    }
  }

  private assertNoEffectiveBranch(stream: IEventHistoryStreamRef): void {
    for (const row of Array.from(this.branches.values())) {
      if (
        row.streamType === stream.streamType &&
        row.streamId === stream.streamId &&
        row.status === 'effective'
      ) {
        throw new EventHistoryBranchError(
          'duplicate-effective-branch',
          `Stream ${stream.streamType}/${stream.streamId} is already effective on branch '${row.branchId}'; there may be only one`,
        );
      }
    }
  }

  private installHead(branch: IEventHistoryBranch, installedAt: string): void {
    this.heads.set(streamKey(branch), {
      streamType: branch.streamType,
      streamId: branch.streamId,
      branchId: branch.branchId,
      effectiveGeneration: 1,
      installedAt,
    });
  }
}
