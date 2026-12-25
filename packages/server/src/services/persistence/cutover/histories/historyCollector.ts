/**
 * Accumulates histories and issues. Severity is fixed per code so a
 * caller cannot soften a blocking finding.
 */
import type { ISqliteRecordRef } from '../links/sqliteLinkTypes';

import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import {
  type ISqliteHistory,
  type ISqliteHistoryIssue,
  SqliteHistoryIssueCode,
  SqliteHistorySeverity,
} from './sqliteHistoryTypes';

const REVIEW_ONLY: ReadonlySet<SqliteHistoryIssueCode> = new Set([
  SqliteHistoryIssueCode.ProvenanceMissing,
  SqliteHistoryIssueCode.RewoundBranchUnverified,
]);

function severityOf(code: SqliteHistoryIssueCode): SqliteHistorySeverity {
  return REVIEW_ONLY.has(code)
    ? SqliteHistorySeverity.Review
    : SqliteHistorySeverity.Blocking;
}

/** Only the error class: owner messages can quote stored content. */
export function refusedBy(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** An owner's refusal, by class and message. Owners name ids, not content. */
export function refusal(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** sha256 of the canonical JSON of a value. */
export function digestOf(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export class SqliteHistoryCollector {
  readonly histories: ISqliteHistory[] = [];
  readonly issues: ISqliteHistoryIssue[] = [];

  issue(
    historyId: string,
    code: SqliteHistoryIssueCode,
    refs: readonly ISqliteRecordRef[],
    detail: string,
  ): void {
    this.issues.push({
      historyId,
      code,
      severity: severityOf(code),
      refs,
      detail,
    });
  }

  blocking(historyId: string): boolean {
    return this.issues.some(
      (issue) =>
        issue.historyId === historyId &&
        issue.severity === SqliteHistorySeverity.Blocking,
    );
  }
}
