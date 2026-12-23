/**
 * Shareable summary of a browser inventory. It carries counts, versions and
 * issue codes only: no storage keys, record ids, campaign ids or values, so
 * it can be posted without exposing player data or credentials.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import type {
  BrowserInventoryIssueCode,
  BrowserInventoryKind,
  BrowserInventoryStatus,
  IBrowserInventory,
  IBrowserInventoryCount,
  IBrowserInventoryDatabase,
} from './browserInventoryTypes';

export interface IBrowserInventoryIssueTally {
  readonly kind: BrowserInventoryKind;
  readonly code: BrowserInventoryIssueCode;
  readonly status: BrowserInventoryStatus;
  readonly count: number;
}

export interface IBrowserInventoryReport {
  readonly snapshotProof: string;
  readonly databases: readonly IBrowserInventoryDatabase[];
  readonly itemCount: number;
  readonly campaignCount: number;
  readonly complete: boolean;
  readonly counts: readonly IBrowserInventoryCount[];
  readonly issues: readonly IBrowserInventoryIssueTally[];
}

export function reportBrowserInventory(
  inventory: IBrowserInventory,
): IBrowserInventoryReport {
  const tallies = new Map<string, IBrowserInventoryIssueTally>();
  for (const item of inventory.items) {
    for (const issue of item.issues) {
      const key = `${item.kind}\u0000${issue.code}\u0000${item.status}`;
      tallies.set(key, {
        kind: item.kind,
        code: issue.code,
        status: item.status,
        count: (tallies.get(key)?.count ?? 0) + 1,
      });
    }
  }
  return {
    snapshotProof: inventory.snapshotProof,
    databases: inventory.databases,
    itemCount: inventory.items.length,
    campaignCount: inventory.campaigns.length,
    complete: inventory.complete,
    counts: inventory.counts,
    issues: [...tallies.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, tally]) => tally),
  };
}
