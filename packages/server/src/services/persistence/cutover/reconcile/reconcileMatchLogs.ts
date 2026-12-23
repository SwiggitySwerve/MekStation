/**
 * Browser match logs, read once for every reconcile consumer. Each log is
 * the snapshot's match metadata and event records for one match id; its
 * events are rebuilt in sequence order and read through the gated history
 * check the file adapter uses (`analyzeEventHistory`: producer version,
 * Replay Library admission pipeline, opening and order checks).
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import {
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  type IBrowserInventory,
  type IBrowserInventoryItem,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';

import {
  analyzeEventHistory,
  type IEventHistoryAnalysis,
} from '../files/fileHistoryEvents';
import { readItemValue } from './reconcileContext';

export interface IBrowserMatchLog {
  /** Metadata and event items, in inventory order. */
  readonly items: IBrowserInventoryItem[];
  readonly events: { sequence: number; event: unknown }[];
  unreadable: number;
}

export function collectBrowserMatchLogs(
  snapshot: IBrowserStoreSnapshot,
  inventory: IBrowserInventory,
): Map<string, IBrowserMatchLog> {
  const logs = new Map<string, IBrowserMatchLog>();
  const logOf = (matchId: string) => {
    const log = logs.get(matchId) ?? { items: [], events: [], unreadable: 0 };
    logs.set(matchId, log);
    return log;
  };
  for (const item of inventory.items) {
    if (item.kind === Kind.Match && item.id) logOf(item.id).items.push(item);
    if (item.kind !== Kind.MatchEvent) continue;
    const matchId = item.links.find((link) => link.kind === LinkKind.Match)?.id;
    if (!matchId) continue;
    const log = logOf(matchId);
    log.items.push(item);
    const record = readItemValue(snapshot, item) as
      | { sequence?: unknown; event?: unknown }
      | undefined;
    if (record && typeof record.sequence === 'number' && record.event) {
      log.events.push({ sequence: record.sequence, event: record.event });
    } else {
      log.unreadable += 1;
    }
  }
  return logs;
}

export type BrowserLogAnalysis =
  | {
      readonly admitted: true;
      /** The gated events, in sequence order. */
      readonly events: readonly IGameEvent[];
      readonly analysis: IEventHistoryAnalysis & {
        readonly stream: NonNullable<IEventHistoryAnalysis['stream']>;
        readonly outcome: NonNullable<IEventHistoryAnalysis['outcome']>;
      };
    }
  | { readonly admitted: false; readonly codes: readonly string[] };

/** Gated analysis of a log with at least one event record. */
export function analyzeBrowserMatchLog(
  matchId: string,
  log: IBrowserMatchLog,
): BrowserLogAnalysis {
  const ordered = [...log.events].sort((a, b) => a.sequence - b.sequence);
  let ndjson: string | null = null;
  try {
    ndjson = ordered.map(({ event }) => JSON.stringify(event)).join('\n');
  } catch {
    ndjson = null;
  }
  const events = ordered.map(({ event }) => event as IGameEvent);
  let analysis: IEventHistoryAnalysis | null = null;
  if (ndjson !== null && log.unreadable === 0) {
    try {
      analysis = analyzeEventHistory({
        events,
        ndjson,
        streamId: `browser/${matchId}`,
        expectedMatchId: matchId,
      });
    } catch {
      analysis = null;
    }
  }
  if (!analysis?.stream || !analysis.outcome || analysis.issues.length > 0) {
    return {
      admitted: false,
      codes: analysis
        ? [
            ...new Set(
              analysis.issues.map((issue) => `${issue.status}:${issue.code}`),
            ),
          ]
        : [`not admitted; ${log.unreadable} unreadable event record(s)`],
    };
  }
  return {
    admitted: true,
    events,
    analysis: {
      ...analysis,
      stream: analysis.stream,
      outcome: analysis.outcome,
    },
  };
}
