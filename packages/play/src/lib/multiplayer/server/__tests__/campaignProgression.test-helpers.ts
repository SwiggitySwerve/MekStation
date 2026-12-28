import type {
  EventHistoryBranchStatus,
  IEventHistoryBranch,
} from '@/lib/events/journal/EventHistoryBranchContract';
import type { ICampaignProgressionReaders } from '@/lib/multiplayer/server/CampaignProgressionGate';
import type { ICoordinatedCorrectionSaga } from '@/lib/multiplayer/server/history/CoordinatedCorrectionSagaTypes';

/** A campaign stream's branch row, `root` or a child of it at revision 1. */
export function branchRecord(
  campaignId: string,
  branchId: string,
  status: EventHistoryBranchStatus,
): IEventHistoryBranch {
  const isRoot = branchId === 'root';
  return {
    streamType: 'campaign',
    streamId: campaignId,
    branchId,
    parentBranchId: isRoot ? null : 'root',
    ancestorDepth: isRoot ? 0 : 1,
    baseRevision: isRoot ? 0 : 1,
    baseEventId: isRoot ? null : 'evt-1',
    baseDigest: 'digest',
    status,
    createdBy: 'gm',
    reason: 'test',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

/** A coordinated correction saga of `match-1` at `state`. */
export function sagaRecord(
  state: ICoordinatedCorrectionSaga['state'],
): ICoordinatedCorrectionSaga {
  return {
    matchId: 'match-1',
    outcomeId: 'outcome-1',
    outcomeVersion: 2,
    targetRevision: 4,
    state,
    blockedReason: null,
    sourceRecordedAt: '2026-01-01T00:00:00.000Z',
    manifestSealedAt: '2026-01-01T00:00:01.000Z',
    targetRecordedAt:
      state === 'target-pending' || state === 'completed'
        ? '2026-01-01T00:00:02.000Z'
        : null,
    updatedAt: '2026-01-01T00:00:03.000Z',
    candidateBranchId: 'candidate-1',
  };
}

/** Progression readers that answer nothing, except for `overrides`. */
export function readers(
  overrides: Partial<ICampaignProgressionReaders>,
): ICampaignProgressionReaders {
  return {
    readEffectiveHead: () => null,
    readBranch: () => null,
    readSagaForCampaign: () => null,
    readManifestVerdict: () => null,
    ...overrides,
  };
}
