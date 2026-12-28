import type {
  ICommandCommitResult,
  IPlayerCommandResult,
} from '@/types/command-screen';

export function projectCommandResultForPlayer<TPublic>(
  result: ICommandCommitResult<TPublic, unknown>,
): IPlayerCommandResult<TPublic> {
  return {
    commandId: result.commandId,
    previewId: result.previewId,
    domain: result.domain,
    status: result.status,
    subjectRefs: result.subjectRefs,
    publicEffect: result.publicEffect,
    rejectionReason: result.rejectionReason,
    resultingState: result.resultingState,
    ledgerRef: result.ledgerRef,
    diagnosticEvent: result.diagnosticEvent,
    committedAt: result.committedAt,
  };
}
