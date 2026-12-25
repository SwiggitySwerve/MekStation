/**
 * Accumulates links and findings. A link's status follows from its
 * targets: one is resolved, several are ambiguous, none is dangling when
 * required and absent when optional. Dangling and ambiguous links are also
 * findings, so the coordinator can block on findings alone.
 */
import {
  type ISqliteLink,
  type ISqliteLinkFinding,
  type ISqliteRecordRef,
  SqliteLinkFindingCode,
  type SqliteLinkKind,
  SqliteLinkSeverity,
  SqliteLinkStatus,
} from './sqliteLinkTypes';

export interface ILinkRequest {
  readonly kind: SqliteLinkKind;
  readonly from: ISqliteRecordRef;
  readonly field: string;
  readonly targetId: string;
  readonly targets: readonly ISqliteRecordRef[];
  readonly required: boolean;
  /** False when the store holding the target was not supplied. */
  readonly checked?: boolean;
}

export class SqliteLinkCollector {
  readonly links: ISqliteLink[] = [];
  readonly findings: ISqliteLinkFinding[] = [];

  link(request: ILinkRequest): void {
    const { targets, required } = request;
    const status =
      request.checked === false
        ? SqliteLinkStatus.Unchecked
        : targets.length === 1
          ? SqliteLinkStatus.Resolved
          : targets.length > 1
            ? SqliteLinkStatus.Ambiguous
            : required
              ? SqliteLinkStatus.Dangling
              : SqliteLinkStatus.Absent;
    this.links.push({
      kind: request.kind,
      from: request.from,
      field: request.field,
      targetId: request.targetId,
      targets: status === SqliteLinkStatus.Unchecked ? [] : [...targets],
      required,
      status,
    });
    if (status === SqliteLinkStatus.Dangling) {
      this.finding(
        SqliteLinkFindingCode.DanglingReference,
        SqliteLinkSeverity.Dangling,
        [request.from],
        `${request.kind}: ${request.field} names ${request.targetId}, which no record holds`,
      );
    } else if (status === SqliteLinkStatus.Ambiguous) {
      this.finding(
        SqliteLinkFindingCode.AmbiguousReference,
        SqliteLinkSeverity.Ambiguous,
        [request.from, ...targets],
        `${request.kind}: ${request.field} names ${request.targetId}, which ${targets.length} records hold`,
      );
    }
  }

  finding(
    code: SqliteLinkFindingCode,
    severity: SqliteLinkSeverity,
    refs: readonly ISqliteRecordRef[],
    detail: string,
  ): void {
    this.findings.push({ code, severity, refs: [...refs], detail });
  }
}

/** Index rows by an id; several rows under one id stay together. */
export function indexBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string | null,
): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) continue;
    index.set(key, [...(index.get(key) ?? []), item]);
  }
  return index;
}

/** How often each key occurs among the values; every key is listed. */
export function tally<K extends string>(
  keys: readonly K[],
  values: readonly K[],
): Record<K, number> {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<
    K,
    number
  >;
  for (const value of values) counts[value] += 1;
  return counts;
}
