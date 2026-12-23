import {
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  type IBrowserInventoryItem,
} from '@/services/persistence/cutover/browser';
/**
 * Campaigns, their rosters, battle outcomes and vault pilots. A browser
 * campaign body is compared with the SQLite envelope body of the same id
 * by `hashState` (canonical JSON, the hash the browser inventory uses for
 * its own copy check). Rosters, outcomes and pilots are compared by id.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { hashState } from '@/utils/events/hashUtils';

import { type ICampaignIdentity } from '../links';
import { text } from '../links/sqliteLinkReader';
import {
  block,
  browserRef,
  compareText,
  type IJoinContext,
  readItemValue,
  rowFor,
  sqliteBattle,
} from './reconcileContext';
import {
  CampaignJoinStatus,
  type ICampaignJoin,
  ReconcileBlockerCode,
} from './reconcileTypes';

/** Where the campaign body sits inside each body-bearing persisted value. */
const BODY_PATHS: ReadonlyMap<Kind, string> = new Map([
  [Kind.ActiveCampaignCopy, '.state.campaign'],
  [Kind.CampaignRecord, '.state'],
]);

function sqliteBodyHash(
  ctx: IJoinContext,
  identity: ICampaignIdentity,
): string | null {
  const row = rowFor(ctx, identity.ref);
  const payload = row ? text(row.cells.payload) : null;
  if (payload === null) return null;
  try {
    const body = (JSON.parse(payload) as { body?: unknown })?.body;
    return body && typeof body === 'object' ? hashState(body) : null;
  } catch {
    return null;
  }
}

function browserBodyHash(
  ctx: IJoinContext,
  item: IBrowserInventoryItem,
): string | null {
  const body = readItemValue(ctx.snapshot, item, BODY_PATHS.get(item.kind));
  return body && typeof body === 'object' ? hashState(body) : null;
}

const missing = (from: Iterable<string>, inSet: ReadonlySet<string>) =>
  [...from].filter((id) => !inSet.has(id)).length;

function idsOf(ctx: IJoinContext, kind: Kind, campaignId: string): Set<string> {
  return new Set(
    ctx.inventory.items.flatMap((item) =>
      item.kind === kind && item.campaignId === campaignId && item.id
        ? [item.id]
        : [],
    ),
  );
}

function joinCampaign(
  ctx: IJoinContext,
  campaignId: string,
  items: readonly IBrowserInventoryItem[],
  identity: ICampaignIdentity | undefined,
): ICampaignJoin {
  const browser = items.map(browserRef);
  if (!identity) {
    return {
      campaignId,
      browser,
      status: CampaignJoinStatus.BrowserOnly,
      sqlite: null,
    };
  }
  const refs = { browser, sqlite: [identity.ref] };
  const sqliteHash = sqliteBodyHash(ctx, identity);
  const browserHashes = items.map((item) => browserBodyHash(ctx, item));
  if (sqliteHash === null || browserHashes.some((hash) => hash === null)) {
    block(
      ctx,
      ReconcileBlockerCode.CampaignUnreadable,
      campaignId,
      refs,
      sqliteHash === null
        ? 'SQLite envelope body not readable through the verified handle'
        : 'browser campaign body not readable',
    );
    return {
      campaignId,
      browser,
      status: CampaignJoinStatus.Unreadable,
      sqlite: identity.ref,
    };
  }
  if (browserHashes.every((hash) => hash === sqliteHash)) {
    return {
      campaignId,
      browser,
      status: CampaignJoinStatus.Same,
      sqlite: identity.ref,
    };
  }
  const pending = idsOf(ctx, Kind.PendingOutcome, campaignId);
  const processed = idsOf(ctx, Kind.ProcessedOutcome, campaignId);
  const sqlitePending = new Set(identity.pendingOutcomeMatchIds);
  const sqliteProcessed = new Set(identity.processedBattleIds);
  block(
    ctx,
    ReconcileBlockerCode.CampaignDivergent,
    campaignId,
    refs,
    `${browserHashes.filter((h) => h !== sqliteHash).length} of ${items.length} browser copies differ; ` +
      `pending ids only in browser ${missing(pending, sqlitePending)}, only in SQLite ${missing(sqlitePending, pending)}; ` +
      `processed ids only in browser ${missing(processed, sqliteProcessed)}, only in SQLite ${missing(sqliteProcessed, processed)}`,
  );
  return {
    campaignId,
    browser,
    status: CampaignJoinStatus.Divergent,
    sqlite: identity.ref,
  };
}

/** Browser roster units and pilots against the SQLite roster projection. */
function joinRoster(
  ctx: IJoinContext,
  roster: IBrowserInventoryItem,
  identity: ICampaignIdentity,
): void {
  const campaignId = identity.campaignId;
  const children = ctx.inventory.items.filter(
    (item) =>
      item.source.location === roster.source.location &&
      item.source.key === roster.source.key &&
      item.campaignId === campaignId &&
      (item.kind === Kind.RosterUnit || item.kind === Kind.RosterPilot),
  );
  const units = new Map(identity.roster.map((unit) => [unit.unitId, unit]));
  const pilots = new Set(identity.rosterPilotIds);
  const differences: string[] = [];
  const browserUnits = new Set<string>();
  const browserPilots = new Set<string>();
  for (const child of children) {
    if (!child.id) continue;
    if (child.kind === Kind.RosterPilot) {
      browserPilots.add(child.id);
      continue;
    }
    browserUnits.add(child.id);
    const sqliteUnit = units.get(child.id);
    if (!sqliteUnit) continue;
    const design = child.links.find(
      (link) =>
        link.kind === LinkKind.CustomDesign ||
        link.kind === LinkKind.CanonicalUnit,
    );
    const custom = design?.kind === LinkKind.CustomDesign;
    const sqliteCustom = sqliteUnit.unitSource === 'custom';
    if (
      (design?.id ?? null) !== sqliteUnit.unitRef ||
      custom !== sqliteCustom ||
      (custom && (design?.version ?? null) !== sqliteUnit.sourceVersion)
    ) {
      differences.push(`unit ${child.id} design`);
    }
    const pilot = child.links.find(
      (link) => link.kind === LinkKind.RosterPilot,
    );
    if ((pilot?.id ?? null) !== sqliteUnit.pilotId) {
      differences.push(`unit ${child.id} pilot`);
    }
  }
  const unitsOnly = [
    missing(browserUnits, new Set(units.keys())),
    missing(units.keys(), browserUnits),
  ];
  const pilotsOnly = [
    missing(browserPilots, pilots),
    missing(pilots, browserPilots),
  ];
  if (unitsOnly.some(Boolean) || pilotsOnly.some(Boolean)) {
    differences.push(
      `units only in browser ${unitsOnly[0]}, only in SQLite ${unitsOnly[1]}; pilots only in browser ${pilotsOnly[0]}, only in SQLite ${pilotsOnly[1]}`,
    );
  }
  if (differences.length > 0) {
    block(
      ctx,
      ReconcileBlockerCode.RosterDivergent,
      campaignId,
      { browser: [browserRef(roster)], sqlite: [identity.ref] },
      differences.join('; '),
    );
  }
}

/** A match pending on one side and processed on the other, per campaign. */
function joinOutcomes(ctx: IJoinContext): void {
  for (const item of ctx.inventory.items) {
    const pending = item.kind === Kind.PendingOutcome;
    if (
      (!pending && item.kind !== Kind.ProcessedOutcome) ||
      !item.id ||
      !item.campaignId
    )
      continue;
    const battle = sqliteBattle(ctx, item.id);
    const other = pending ? battle?.processedIn : battle?.pendingIn;
    if (other?.includes(item.campaignId)) {
      block(
        ctx,
        ReconcileBlockerCode.OutcomeConflict,
        item.id,
        {
          browser: [browserRef(item)],
          sqlite: battle?.inbox.map((entry) => entry.ref) ?? [],
        },
        `campaign ${item.campaignId}: ${pending ? 'pending' : 'processed'} in the browser, ${pending ? 'processed' : 'pending'} in SQLite`,
      );
    }
  }
}

/** Vault pilots held by both stores cannot be compared field by field. */
function joinVaultPilots(ctx: IJoinContext): void {
  const rows = ctx.reader?.table('pilots').rows ?? [];
  const byId = new Map(rows.map((row) => [text(row.cells.id), row.ref]));
  for (const item of ctx.inventory.items) {
    if (item.kind !== Kind.VaultPilot || !item.id) continue;
    const ref = byId.get(item.id);
    if (!ref) continue;
    block(
      ctx,
      ReconcileBlockerCode.PilotCollision,
      item.id,
      { browser: [browserRef(item)], sqlite: [ref] },
      'vault pilot id held by both stores; no shared content hash exists',
    );
  }
}

export function joinCampaigns(ctx: IJoinContext): ICampaignJoin[] {
  const identities = new Map(
    ctx.sqlite.campaigns.map((c) => [c.campaignId, c]),
  );
  const bodies = new Map<string, IBrowserInventoryItem[]>();
  for (const item of ctx.inventory.items) {
    if (!BODY_PATHS.has(item.kind) || !item.id) continue;
    bodies.set(item.id, [...(bodies.get(item.id) ?? []), item]);
  }
  const joins = [...bodies]
    .sort(([a], [b]) => compareText(a, b))
    .map(([id, items]) => joinCampaign(ctx, id, items, identities.get(id)));
  for (const item of ctx.inventory.items) {
    if (item.kind !== Kind.Roster || !item.campaignId) continue;
    const identity = identities.get(item.campaignId);
    if (identity) joinRoster(ctx, item, identity);
  }
  joinOutcomes(ctx);
  joinVaultPilots(ctx);
  return joins;
}
