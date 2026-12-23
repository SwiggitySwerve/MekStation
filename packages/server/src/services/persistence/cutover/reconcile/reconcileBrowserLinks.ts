/**
 * Offline join of a browser snapshot with the SQLite link inventory, the
 * staging campaign handle and, optionally, the file history report
 * (Phase 5). Pure apart from read-only statements on the explicit handle:
 * it opens nothing, writes nothing and touches no global store. Every
 * missing, conflicting, unsupported or ambiguous piece of evidence is a
 * blocker; the report is clean only when there are none.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  BrowserInventoryStatus,
  type IBrowserInventoryItem,
} from '@/services/persistence/cutover/browser';

import { joinCampaigns } from './reconcileCampaigns';
import {
  block,
  browserRef,
  compareText,
  type IJoinContext,
} from './reconcileContext';
import { joinDesigns } from './reconcileDesigns';
import {
  assertUsableHandle,
  verifyCampaignHandle,
  verifyFiles,
  verifySnapshot,
  verifySqliteInventory,
} from './reconcileInputs';
import { joinLinks } from './reconcileLinks';
import { joinMatches } from './reconcileMatches';
import {
  BROWSER_LINK_RECONCILIATION_FORMAT,
  CampaignJoinStatus,
  DesignJoinStatus,
  type IBrowserLinkReconciliation,
  type IBrowserRecordRef,
  type IReconcileBlocker,
  type IReconcileBrowserLinksInput,
  LinkResolution,
  MatchJoinStatus,
  ReconcileBlockerCode,
} from './reconcileTypes';

export const BROWSER_LINK_RECONCILIATION_LIMITS: readonly string[] =
  Object.freeze([
    'Canonical catalog designs are outside every joined store and are reported as catalog-not-checked.',
    'Campaign bodies are compared by hashState of the parsed body; any representation difference between the browser and SQLite envelopes blocks as divergent.',
    'SQLite match logs, hosted matches and solo saves carry no replay surface digest in the link inventory, so a browser log sharing their id blocks as not comparable.',
    'Browser match logs are checked review-exact through the gated history reader; no session is hydrated and no seeded continuation is proven.',
    'Vault pilots held by both stores block: no shared content hash exists for them.',
    'Only the campaign handle is read; match-store rows are taken from the link inventory as given.',
  ]);

function tally<K extends string>(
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

function blockUpstream(ctx: IJoinContext): void {
  for (const item of ctx.inventory.items) {
    if (item.status === BrowserInventoryStatus.Verified) continue;
    block(
      ctx,
      ReconcileBlockerCode.BrowserItemNotVerified,
      item.id,
      { browser: [browserRef(item)] },
      `${item.kind} ${item.status}: ${item.issues.map((issue) => issue.code).join(', ')}`,
    );
  }
  for (const finding of ctx.sqlite.findings) {
    block(
      ctx,
      ReconcileBlockerCode.SqliteFinding,
      null,
      { sqlite: finding.refs },
      `${finding.code} (${finding.severity}): ${finding.detail}`,
    );
  }
}

function preservedRefs(
  ctx: IJoinContext,
  designs: readonly string[],
  campaigns: ReadonlySet<string>,
  matches: ReadonlySet<string>,
): IBrowserRecordRef[] {
  const seen = new Map<string, IBrowserRecordRef>();
  const keep = (item: IBrowserInventoryItem) => {
    const ref = browserRef(item);
    seen.set(`${ref.location}\u0000${ref.key}\u0000${ref.path}`, ref);
  };
  for (const item of ctx.inventory.items) {
    const matchId =
      item.kind === Kind.MatchEvent
        ? item.links.find((link) => link.kind === LinkKind.Match)?.id
        : item.id;
    if (
      item.localOnly ||
      (item.kind === Kind.CustomUnitDesign &&
        designs.includes(item.id ?? '')) ||
      (item.campaignId !== null && campaigns.has(item.campaignId)) ||
      ((item.kind === Kind.Match || item.kind === Kind.MatchEvent) &&
        matches.has(matchId ?? ''))
    ) {
      keep(item);
    }
  }
  return [...seen.values()].sort(
    (a, b) =>
      compareText(a.location, b.location) ||
      compareText(a.key, b.key) ||
      compareText(a.path, b.path),
  );
}

function sortBlockers(blockers: IReconcileBlocker[]): IReconcileBlocker[] {
  return [...blockers].sort(
    (a, b) =>
      compareText(a.code, b.code) ||
      compareText(a.id ?? '', b.id ?? '') ||
      compareText(a.detail, b.detail),
  );
}

export function reconcileBrowserLinks(
  input: IReconcileBrowserLinksInput,
): IBrowserLinkReconciliation {
  const blockers: IReconcileBlocker[] = [];
  const sink = { blockers };
  if (!input || typeof input !== 'object') {
    throw new Error(
      'Supply a snapshot, SQLite link inventory and campaign handle',
    );
  }
  assertUsableHandle(input.campaign);
  const sqliteValid = verifySqliteInventory(sink, input.sqlite);
  const reader = sqliteValid
    ? verifyCampaignHandle(sink, input.campaign, input.sqlite)
    : null;
  const files = verifyFiles(sink, input.files);
  const inventory = verifySnapshot(sink, input.snapshot);

  let designs: IBrowserLinkReconciliation['designs'] = [];
  let campaigns: IBrowserLinkReconciliation['campaigns'] = [];
  let matches: IBrowserLinkReconciliation['matches'] = [];
  let links: IBrowserLinkReconciliation['links'] = [];
  let preserved: IBrowserRecordRef[] = [];
  if (inventory && sqliteValid) {
    const ctx: IJoinContext = {
      snapshot: input.snapshot,
      inventory,
      sqlite: input.sqlite,
      reader,
      files,
      blockers,
    };
    blockUpstream(ctx);
    designs = joinDesigns(ctx);
    campaigns = joinCampaigns(ctx);
    matches = joinMatches(ctx);
    links = joinLinks(ctx);
    preserved = preservedRefs(
      ctx,
      designs
        .filter((d) => d.status === DesignJoinStatus.BrowserOnly)
        .map((d) => d.designId),
      new Set(
        campaigns
          .filter((c) => c.status === CampaignJoinStatus.BrowserOnly)
          .map((c) => c.campaignId),
      ),
      new Set(
        matches
          .filter((m) => m.status === MatchJoinStatus.BrowserOnly)
          .map((m) => m.matchId),
      ),
    );
  }
  const sorted = sortBlockers(blockers);
  return {
    format: BROWSER_LINK_RECONCILIATION_FORMAT,
    clean: sorted.length === 0,
    snapshotProof: inventory?.snapshotProof ?? null,
    sqliteInventoryHash: sqliteValid ? input.sqlite.inventoryHash : null,
    designs,
    campaigns,
    matches,
    links,
    preserved,
    blockers: sorted,
    counts: {
      blockers: tally(
        Object.values(ReconcileBlockerCode),
        sorted.map((b) => b.code),
      ),
      designs: tally(
        Object.values(DesignJoinStatus),
        designs.map((d) => d.status),
      ),
      campaigns: tally(
        Object.values(CampaignJoinStatus),
        campaigns.map((c) => c.status),
      ),
      matches: tally(
        Object.values(MatchJoinStatus),
        matches.map((m) => m.status),
      ),
      links: tally(
        Object.values(LinkResolution),
        links.flatMap((l) => l.resolvedIn),
      ),
      preserved: preserved.length,
    },
    limits: BROWSER_LINK_RECONCILIATION_LIMITS,
  };
}
