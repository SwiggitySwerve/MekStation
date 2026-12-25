import type {
  CommandCommitStatus,
  ICommandCommitResult,
  ICommandDiagnosticMetadata,
  ICommandPreview,
  ICommandReason,
  IPlayerCommandResult,
} from '@/types/command-screen';

const NON_SUCCESS_COMMIT_STATUSES = new Set<CommandCommitStatus>([
  'rejected',
  'drift',
  'manual-required',
]);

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

export function buildCommitDiagnosticMetadata(
  result: ICommandCommitResult,
): ICommandDiagnosticMetadata {
  return {
    domain: result.domain,
    commandId: result.commandId,
    previewId: result.previewId,
    status: result.status,
    authority: result.authority,
    subjectRefIds: result.subjectRefs.map((ref) => ref.id),
    reasonCodes: result.rejectionReason ? [result.rejectionReason.code] : [],
    userVisibleStateChanged: !NON_SUCCESS_COMMIT_STATUSES.has(result.status),
  };
}
