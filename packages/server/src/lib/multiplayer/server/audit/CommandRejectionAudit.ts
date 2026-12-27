/**
 * The live command path's rejection-audit port. Rows are only added to
 * `action_audit`, one per command id, so a retried refusal writes no second
 * row. The stored reason is the safe one, `command-rejected`: players read
 * these rows, so a finer reason would tell them about authority state.
 *
 * NEVER FATAL. A typed audit failure is swallowed and the refusal still
 * stands.
 */

import { sha256 } from 'js-sha256';

import type {
  IActionAuditRepository,
  IFailedActionAuditInsert,
} from '@/lib/events/audit/IActionAuditRepository';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import { ActionAuditError } from '@/lib/events/audit/IActionAuditRepository';
import { SQLiteActionAuditRepository } from '@/lib/events/audit/SQLiteActionAuditRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

export interface ICommandRejectionAuditInput {
  /** Server-derived viewer. Actor identity never comes off the wire. */
  readonly viewer: IAuthorizedViewer;
  /** The match whose host refused the command. */
  readonly matchId: string;
  /** The envelope's command identity; null when it named none. */
  readonly commandId: string | null;
  /** The refused command payload, digested as integrity linkage. */
  readonly intent: unknown;
  /** Caller-supplied clock reading; this module reads no clock. */
  readonly occurredAt: string;
}

/**
 * Records one terminal command rejection. Synchronous because the
 * underlying repository is (better-sqlite3), which is what lets a
 * caller place the write strictly before it broadcasts the refusal.
 */
export interface ICommandRejectionAuditPort {
  recordCommandRejection(input: ICommandRejectionAuditInput): void;
}

/**
 * Key-sorted JSON so a retried envelope digests identically even when
 * its keys arrive in a different order.
 *
 * Not cosmetic: the repository treats the same command id with a
 * different digest as an identity conflict, so an order-sensitive
 * digest would turn an honest retry into a conflict and lose the
 * append-once property this seam exists to prove.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const members = keys.map(
    (key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`,
  );
  return `{${members.join(',')}}`;
}

/**
 * Integrity linkage for a refused command: a digest over the identity
 * and the payload, so a later reader can tell "this id was refused"
 * from "a DIFFERENT command reused this id".
 */
export function commandRejectionDigest(
  matchId: string,
  commandId: string,
  intent: unknown,
): string {
  return sha256(canonicalJson({ commandId, intent, matchId }));
}

/** Writes rejections to the append-once `action_audit` table. */
class ActionAuditCommandRejectionPort implements ICommandRejectionAuditPort {
  public constructor(private readonly repository: IActionAuditRepository) {}

  /**
   * Appends the single rejected row for this command. An envelope that names
   * no command id writes none; for audit errors see NEVER FATAL above.
   */
  public recordCommandRejection(input: ICommandRejectionAuditInput): void {
    const commandId = input.commandId;
    if (commandId === null || commandId.trim().length === 0) return;

    const insert: IFailedActionAuditInsert = {
      campaignSessionId: input.viewer.campaignSessionId,
      matchId: input.matchId,
      streamType: 'match',
      streamId: input.matchId,
      commandId,
      commandDigest: commandRejectionDigest(
        input.matchId,
        commandId,
        input.intent,
      ),
      actor: {
        principalId: input.viewer.principalId,
        participantId: input.viewer.participantId,
        role: input.viewer.role,
      },
      lifecycleState: 'rejected',
      safeReasonCode: 'command-rejected',
      correlationId: null,
      createdAt: input.occurredAt,
      committedFirstRevision: null,
      committedLastRevision: null,
      committedEventCount: null,
    };

    try {
      this.repository.recordLifecycle(insert);
    } catch (error) {
      // A typed audit refusal (conflicting reuse of a command id, or a
      // row the closed-set guards reject) must not escalate a clean
      // command refusal into an internal error.
      if (!(error instanceof ActionAuditError)) throw error;
    }
  }
}

/**
 * This process's rejection-audit port, or null when it has no database: a
 * browser or unit-test host must still be able to refuse a command.
 */
export function selectCommandRejectionAudit(): ICommandRejectionAuditPort | null {
  const service = getSQLiteService();
  if (!service.isInitialized()) return null;
  return new ActionAuditCommandRejectionPort(
    new SQLiteActionAuditRepository(service.getDatabase()),
  );
}
