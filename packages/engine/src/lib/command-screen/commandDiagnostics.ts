import type {
  CommandDiagnosticEvent,
  CommandScreenAuthority,
  CommandScreenDomain,
  ICommandSubjectRef,
} from '@/types/command-screen';
import type { IDiagnosticLogEntry, LogLevel } from '@/utils/logger';

import { logger } from '@/utils/logger';

export const COMMAND_DIAGNOSTIC_SERVICE = 'command-screen';

export interface ICommandDiagnosticInput {
  readonly level?: LogLevel;
  readonly service?: string;
  readonly event: CommandDiagnosticEvent;
  readonly message?: string;
  readonly commandId: string;
  readonly previewId?: string;
  readonly domain: CommandScreenDomain;
  readonly status: string;
  readonly authority?: CommandScreenAuthority;
  readonly subjectRefs?: readonly ICommandSubjectRef[];
  readonly subjectRefIds?: readonly string[];
  readonly reasonCodes?: readonly string[];
  readonly userVisibleStateChanged: boolean;
  readonly ledgerRef?: string;
  readonly persistenceRef?: string;
  readonly resultingStateSummary?: string;
  readonly entityIds?: Record<string, string>;
  readonly metadata?: Record<string, unknown>;
  readonly error?: unknown;
}

export interface IMalformedCommandPayloadInput extends Omit<
  ICommandDiagnosticInput,
  'event' | 'level' | 'status' | 'userVisibleStateChanged'
> {
  readonly payloadKind: string;
}

export function logCommandDiagnostic(
  input: ICommandDiagnosticInput,
): IDiagnosticLogEntry {
  const subjectRefIds = normalizeSubjectRefIds(input);
  const entry = logger.diagnostic({
    level: input.level ?? defaultLevelForEvent(input.event),
    service: input.service ?? COMMAND_DIAGNOSTIC_SERVICE,
    event: input.event,
    message: input.message,
    entityIds: {
      commandId: input.commandId,
      ...(input.previewId ? { previewId: input.previewId } : {}),
      ...(input.ledgerRef ? { ledgerRef: input.ledgerRef } : {}),
      ...(input.persistenceRef ? { persistenceRef: input.persistenceRef } : {}),
      ...(subjectRefIds.length === 1 ? { subjectId: subjectRefIds[0] } : {}),
      ...(input.entityIds ?? {}),
    },
    metadata: {
      domain: input.domain,
      commandId: input.commandId,
      previewId: input.previewId,
      status: input.status,
      authority: input.authority,
      subjectRefIds,
      reasonCodes: input.reasonCodes ?? [],
      userVisibleStateChanged: input.userVisibleStateChanged,
      ledgerRef: input.ledgerRef,
      persistenceRef: input.persistenceRef,
      resultingStateSummary: input.resultingStateSummary,
      ...(input.metadata ?? {}),
    },
    error: input.error,
  });

  return entry;
}

export function logMalformedCommandPayload(
  input: IMalformedCommandPayloadInput,
): IDiagnosticLogEntry {
  return logCommandDiagnostic({
    event: 'command_malformed_payload_rejected',
    level: 'warn',
    message: 'Rejected malformed command payload before state mutation.',
    status: 'rejected',
    userVisibleStateChanged: false,
    ...input,
    metadata: {
      payloadKind: input.payloadKind,
      ...(input.metadata ?? {}),
    },
  });
}

export function logInvalidCommandAction(
  input: Omit<
    ICommandDiagnosticInput,
    'event' | 'level' | 'status' | 'userVisibleStateChanged'
  > & {
    readonly status?: string;
  },
): IDiagnosticLogEntry {
  return logCommandDiagnostic({
    event: 'command_invalid_action_rejected',
    level: 'warn',
    message: 'Rejected invalid command action before state mutation.',
    status: input.status ?? 'rejected',
    userVisibleStateChanged: false,
    ...input,
  });
}

function normalizeSubjectRefIds(
  input: Pick<ICommandDiagnosticInput, 'subjectRefs' | 'subjectRefIds'>,
): readonly string[] {
  return [
    ...(input.subjectRefIds ?? []),
    ...(input.subjectRefs?.map((ref) => ref.id) ?? []),
  ].filter((id, index, all) => id.length > 0 && all.indexOf(id) === index);
}

function defaultLevelForEvent(event: CommandDiagnosticEvent): LogLevel {
  if (
    event === 'command_malformed_payload_rejected' ||
    event === 'command_preview_rejected' ||
    event === 'command_invalid_action_rejected' ||
    event === 'command_commit_rejected' ||
    event === 'command_commit_drift_detected'
  ) {
    return 'warn';
  }
  return 'info';
}
