/**
 * Custom designs: each browser design is joined with the SQLite design of
 * the same id. Content is compared only through the browser owner's
 * canonical content hash (`computeDesignContentHash`), applied to the
 * browser value and to the SQLite current row and every saved version.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  BrowserInventoryKind,
  computeDesignContentHash,
  type IBrowserInventoryItem,
} from '@/services/persistence/cutover/browser';

import { type IDesignIdentity, type ISqliteRecordRef } from '../links';
import { text } from '../links/sqliteLinkReader';
import {
  block,
  browserRef,
  compareText,
  type IJoinContext,
  readItemValue,
  rowFor,
} from './reconcileContext';
import {
  DesignJoinStatus,
  type IDesignJoin,
  ReconcileBlockerCode,
} from './reconcileTypes';

function hashRow(
  ctx: IJoinContext,
  ref: ISqliteRecordRef,
): string | null | undefined {
  const row = rowFor(ctx, ref);
  const data = row ? text(row.cells.data) : null;
  if (data === null) return undefined;
  try {
    return computeDesignContentHash(JSON.parse(data));
  } catch {
    return null;
  }
}

function joinOne(
  ctx: IJoinContext,
  item: IBrowserInventoryItem,
  designId: string,
  identity: IDesignIdentity | undefined,
): IDesignJoin {
  const ref = browserRef(item);
  const contentHash = computeDesignContentHash(
    readItemValue(ctx.snapshot, item),
  );
  const base = { designId, browser: ref, contentHash };
  if (!identity) {
    return {
      ...base,
      status: DesignJoinStatus.BrowserOnly,
      sqlite: null,
      currentVersion: null,
      matchedVersions: [],
      unreadableVersions: [],
    };
  }
  const matchedVersions: number[] = [];
  const unreadableVersions: number[] = [];
  for (const version of identity.versions) {
    const hash = hashRow(ctx, version.ref);
    if (hash === null || hash === undefined)
      unreadableVersions.push(version.version);
    else if (hash === contentHash) matchedVersions.push(version.version);
  }
  const currentRow = hashRow(ctx, identity.ref);
  const sameAsCurrent =
    contentHash !== null &&
    (currentRow === contentHash ||
      matchedVersions.includes(identity.currentVersion));
  const status =
    contentHash === null || !ctx.reader
      ? DesignJoinStatus.Unreadable
      : sameAsCurrent
        ? DesignJoinStatus.Same
        : matchedVersions.length > 0
          ? DesignJoinStatus.Superseded
          : DesignJoinStatus.Divergent;
  const refs = {
    browser: [ref],
    sqlite: [identity.ref, ...identity.versions.map((v) => v.ref)],
  };
  if (status === DesignJoinStatus.Unreadable) {
    block(
      ctx,
      ReconcileBlockerCode.DesignUnreadable,
      designId,
      refs,
      contentHash === null
        ? 'browser design has no content hash'
        : 'campaign handle unverified; SQLite design not compared',
    );
  } else if (status === DesignJoinStatus.Divergent) {
    block(
      ctx,
      ReconcileBlockerCode.DesignDivergent,
      designId,
      refs,
      `browser content matches none of ${identity.versions.length} SQLite version(s) or the current row` +
        (unreadableVersions.length > 0
          ? `; unreadable versions ${unreadableVersions.join(', ')}`
          : ''),
    );
  }
  return {
    ...base,
    status,
    sqlite: identity.ref,
    currentVersion: identity.currentVersion,
    matchedVersions,
    unreadableVersions,
  };
}

export function joinDesigns(ctx: IJoinContext): IDesignJoin[] {
  const sqliteById = new Map<string, IDesignIdentity[]>();
  for (const identity of ctx.sqlite.designs) {
    sqliteById.set(identity.designId, [
      ...(sqliteById.get(identity.designId) ?? []),
      identity,
    ]);
  }
  const browserById = new Map<string, IBrowserInventoryItem[]>();
  for (const item of ctx.inventory.items) {
    if (item.kind !== BrowserInventoryKind.CustomUnitDesign || !item.id)
      continue;
    browserById.set(item.id, [...(browserById.get(item.id) ?? []), item]);
  }
  const joins: IDesignJoin[] = [];
  for (const [designId, items] of [...browserById].sort(([a], [b]) =>
    compareText(a, b),
  )) {
    const identities = sqliteById.get(designId) ?? [];
    if (items.length > 1 || identities.length > 1) {
      block(
        ctx,
        ReconcileBlockerCode.DesignDivergent,
        designId,
        {
          browser: items.map(browserRef),
          sqlite: identities.map((identity) => identity.ref),
        },
        `id held by ${items.length} browser and ${identities.length} SQLite design(s)`,
      );
    }
    for (const item of items) {
      joins.push(joinOne(ctx, item, designId, identities[0]));
    }
  }
  return joins;
}
