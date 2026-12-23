/**
 * Item construction shared by the browser inventory readers. An item's
 * status is never set directly: it is the status of its worst issue, so a
 * reader cannot report `verified` while holding a problem.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { hashState } from '@/utils/events/hashUtils';

import {
  BrowserInventoryIssueCode,
  BrowserInventoryStatus,
  type BrowserInventoryKind,
  type IBrowserInventoryIssue,
  type IBrowserInventoryItem,
  type IBrowserInventoryJoinKey,
  type IBrowserInventoryLink,
  type IBrowserInventorySource,
  type IBrowserInventoryVersions,
} from './browserInventoryTypes';

const ISSUE_STATUS: Readonly<
  Record<BrowserInventoryIssueCode, BrowserInventoryStatus>
> = {
  [BrowserInventoryIssueCode.Unreadable]: BrowserInventoryStatus.Invalid,
  [BrowserInventoryIssueCode.MissingField]: BrowserInventoryStatus.Invalid,
  [BrowserInventoryIssueCode.IdKeyMismatch]: BrowserInventoryStatus.Invalid,
  [BrowserInventoryIssueCode.InvalidNestedEnvelope]:
    BrowserInventoryStatus.Invalid,
  [BrowserInventoryIssueCode.OutcomeBothPendingAndProcessed]:
    BrowserInventoryStatus.Ambiguous,
  [BrowserInventoryIssueCode.DivergentCampaignCopies]:
    BrowserInventoryStatus.Ambiguous,
  [BrowserInventoryIssueCode.ContentDroppedByMigration]:
    BrowserInventoryStatus.Ambiguous,
  [BrowserInventoryIssueCode.OutdatedTabWrite]:
    BrowserInventoryStatus.Ambiguous,
  [BrowserInventoryIssueCode.LifecycleSlotIgnored]:
    BrowserInventoryStatus.Ambiguous,
  [BrowserInventoryIssueCode.UnsupportedVersion]:
    BrowserInventoryStatus.Unsupported,
  [BrowserInventoryIssueCode.NoLiveOwner]: BrowserInventoryStatus.Unsupported,
  [BrowserInventoryIssueCode.UnrecognizedKey]:
    BrowserInventoryStatus.Unsupported,
  [BrowserInventoryIssueCode.RequiresMigration]:
    BrowserInventoryStatus.Unresolved,
  [BrowserInventoryIssueCode.DanglingReference]:
    BrowserInventoryStatus.Unresolved,
  [BrowserInventoryIssueCode.LifecycleSlotSupersedes]:
    BrowserInventoryStatus.Unresolved,
};

const STATUS_ORDER: readonly BrowserInventoryStatus[] = [
  BrowserInventoryStatus.Invalid,
  BrowserInventoryStatus.Ambiguous,
  BrowserInventoryStatus.Unsupported,
  BrowserInventoryStatus.Unresolved,
  BrowserInventoryStatus.Verified,
];

export function statusOf(
  issues: readonly IBrowserInventoryIssue[],
): BrowserInventoryStatus {
  let worst = STATUS_ORDER.length - 1;
  for (const issue of issues) {
    worst = Math.min(worst, STATUS_ORDER.indexOf(ISSUE_STATUS[issue.code]));
  }
  return STATUS_ORDER[worst];
}

/** Mutable while readers and the link pass work on it; frozen into an item. */
export interface IItemDraft {
  readonly kind: BrowserInventoryKind;
  readonly source: IBrowserInventorySource;
  id: string | null;
  campaignId: string | null;
  versions: IBrowserInventoryVersions;
  joinKey: IBrowserInventoryJoinKey | null;
  designContentHash: string | null;
  localOnly: boolean;
  links: IBrowserInventoryLink[];
  issues: IBrowserInventoryIssue[];
}

export function draftItem(
  kind: BrowserInventoryKind,
  source: IBrowserInventorySource,
  versions: IBrowserInventoryVersions,
  fields: Partial<
    Pick<
      IItemDraft,
      'id' | 'campaignId' | 'joinKey' | 'designContentHash' | 'localOnly'
    >
  > = {},
): IItemDraft {
  return {
    kind,
    source,
    versions,
    id: fields.id ?? null,
    campaignId: fields.campaignId ?? null,
    joinKey: fields.joinKey ?? null,
    designContentHash: fields.designContentHash ?? null,
    localOnly: fields.localOnly ?? false,
    links: [],
    issues: [],
  };
}

export function addIssue(
  item: IItemDraft,
  code: BrowserInventoryIssueCode,
  detail: string,
): void {
  if (!item.issues.some((i) => i.code === code && i.detail === detail)) {
    item.issues.push({ code, detail });
  }
}

export function finishItem(item: IItemDraft): IBrowserInventoryItem {
  return {
    kind: item.kind,
    status: statusOf(item.issues),
    source: item.source,
    id: item.id,
    campaignId: item.campaignId,
    versions: item.versions,
    joinKey: item.joinKey,
    designContentHash: item.designContentHash,
    localOnly: item.localOnly,
    links: item.links,
    issues: item.issues,
  };
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function parseJson(
  text: string,
): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * Canonical design content hash: `hashState` (SHA-256 of
 * `toCanonicalJson`, keys sorted at every depth) over the design object
 * WITHOUT its top-level `id`. The id is the store key (IndexedDB) or row id
 * (SQLite `custom_units.id`) and is reported separately; a server row's
 * `data` can still carry an editor tab id. JSON semantics apply, as they do
 * to the server's `JSON.stringify` writes: Dates hash as ISO strings and
 * undefined fields are omitted. Apply the same function to
 * `JSON.parse(custom_units.data)` or `unit_versions.data` to compare.
 * Returns null for anything that is not a plain object.
 */
export function computeDesignContentHash(design: unknown): string | null {
  const record = asRecord(design);
  if (!record) return null;
  const content: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (key === 'id') continue;
    Object.defineProperty(content, key, {
      value: record[key],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return hashState(content);
}
