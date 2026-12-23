/**
 * Semantic inventory of a verified browser snapshot (Phase 5).
 *
 * Pure and fail-closed: a snapshot whose proofs do not verify is refused
 * whole. Every captured record becomes at least one item, readable or not;
 * nothing is migrated, repaired, merged or dropped, and no authority is
 * assumed. Links that may resolve outside the browser stay `external` for
 * the offline coordinator to join against SQLite via each item's `joinKey`
 * and `designContentHash`.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { readIndexedDbItems } from './browserInventoryIndexedDb';
import { finishItem, type IItemDraft } from './browserInventoryItems';
import { readLocalStorageItems } from './browserInventoryLocal';
import {
  BROWSER_INVENTORY_FORMAT,
  BROWSER_INVENTORY_FORMAT_VERSION,
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  BrowserInventoryStatus,
  type BrowserInventoryResult,
  type IBrowserInventoryCampaign,
  type IBrowserInventoryCount,
  type IBrowserInventoryItem,
  type IBrowserInventorySource,
} from './browserInventoryTypes';
import { findProofMismatches, valueProof } from './browserSnapshotProofs';
import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type IBrowserStoreSnapshot,
} from './browserStoreTypes';

/** Which item kinds a cross-store link resolves against. */
const TARGETS: Partial<Record<LinkKind, readonly Kind[]>> = {
  [LinkKind.Campaign]: [Kind.ActiveCampaignCopy, Kind.CampaignRecord],
  [LinkKind.CustomDesign]: [Kind.CustomUnitDesign],
  [LinkKind.Match]: [Kind.Match, Kind.MatchEvent],
};

function targetId(item: IItemDraft): string | null {
  if (item.kind !== Kind.MatchEvent) return item.id;
  return item.links.find((l) => l.kind === LinkKind.Match)?.id ?? null;
}

/** Upgrades `external` links whose target is in this snapshot. */
function resolveLinks(items: readonly IItemDraft[]): void {
  const present = new Map<LinkKind, Set<string>>();
  for (const [linkKind, kinds] of Object.entries(TARGETS)) {
    const ids = new Set<string>();
    for (const item of items) {
      const id = kinds.includes(item.kind) ? targetId(item) : null;
      if (id !== null) ids.add(id);
    }
    present.set(linkKind as LinkKind, ids);
  }
  for (const item of items) {
    item.links = item.links.map((link) =>
      link.state === 'external' && present.get(link.kind)?.has(link.id)
        ? { ...link, state: 'resolved' }
        : link,
    );
  }
}

function groupCampaigns(
  items: readonly IBrowserInventoryItem[],
): IBrowserInventoryCampaign[] {
  const byId = new Map<string, number[]>();
  items.forEach((item, index) => {
    if (item.campaignId === null) return;
    const list = byId.get(item.campaignId) ?? [];
    list.push(index);
    byId.set(item.campaignId, list);
  });
  return [...byId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([campaignId, indexes]) => ({ campaignId, items: indexes }));
}

function countItems(
  items: readonly IBrowserInventoryItem[],
): IBrowserInventoryCount[] {
  const counts = new Map<string, IBrowserInventoryCount>();
  for (const item of items) {
    const key = `${item.kind}\u0000${item.status}`;
    const prior = counts.get(key);
    counts.set(key, {
      kind: item.kind,
      status: item.status,
      count: (prior?.count ?? 0) + 1,
    });
  }
  return [...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, count]) => count);
}

export function buildBrowserInventory(
  snapshot: IBrowserStoreSnapshot,
): BrowserInventoryResult {
  if (
    snapshot?.format !== BROWSER_SNAPSHOT_FORMAT ||
    snapshot.formatVersion !== BROWSER_SNAPSHOT_FORMAT_VERSION
  ) {
    return {
      ok: false,
      refusals: [
        {
          code: BrowserRefusalCode.InvalidSnapshot,
          location: 'snapshot',
          detail: 'Unknown snapshot format or version',
        },
      ],
    };
  }
  const mismatches = findProofMismatches(snapshot);
  if (mismatches.length > 0) {
    return {
      ok: false,
      refusals: mismatches.map((location) => ({
        code: BrowserRefusalCode.ProofMismatch,
        location,
        detail: 'Content does not match its recorded proof',
      })),
    };
  }
  const drafts = [
    ...readLocalStorageItems(snapshot.localStorage.entries),
    ...readIndexedDbItems(snapshot.databases),
  ];
  resolveLinks(drafts);
  const items = drafts.map(finishItem);
  return {
    ok: true,
    inventory: {
      format: BROWSER_INVENTORY_FORMAT,
      formatVersion: BROWSER_INVENTORY_FORMAT_VERSION,
      snapshotProof: snapshot.proof,
      databases: snapshot.databases.map((db) => ({
        name: db.name,
        present: db.present,
        version: db.version,
      })),
      items,
      campaigns: groupCampaigns(items),
      counts: countItems(items),
      complete: items.every(
        (item) => item.status === BrowserInventoryStatus.Verified,
      ),
    },
  };
}

/**
 * The exact captured string an item points at: the localStorage value as
 * stored, or the codec encoding of an IndexedDB value (decode it with
 * `decodeStructuredValue`). Null when the source is absent or its proof
 * no longer matches. For a nested item this is the whole containing value.
 */
export function readBrowserInventorySource(
  snapshot: IBrowserStoreSnapshot,
  source: Pick<IBrowserInventorySource, 'location' | 'key' | 'proof'>,
): string | null {
  let value: string | undefined;
  if (source.location === 'localStorage') {
    value = snapshot.localStorage.entries.find(
      (e) => e.key === source.key,
    )?.value;
  } else {
    const slash = source.location.indexOf('/');
    const db = snapshot.databases.find(
      (d) => d.name === source.location.slice(0, slash),
    );
    const store = db?.stores.find(
      (s) => s.name === source.location.slice(slash + 1),
    );
    value = store?.records.find((r) => r.key === source.key)?.value;
  }
  return value !== undefined && valueProof(value) === source.proof
    ? value
    : null;
}
