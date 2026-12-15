/**
 * Read-only semantic link inventory over explicit campaign and match
 * handles. It complements `inventorySqliteDatabase`, which proves bytes,
 * keys and declared foreign keys: this reports the undeclared links
 * between records, the identities a conversion must keep apart, and every
 * conflict, ambiguity, dangling reference and unsupported record found.
 *
 * Only the handles passed in are read, only with statements SQLite
 * reports as read-only, and nothing global is opened or changed.
 *
 * @spec openspec/planning/ACTIVE-CHANGES-ROADMAP.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { scanBattles } from './battleLinks';
import { linkCampaignMembers, scanCampaigns } from './campaignLinks';
import { scanConstructions, scanDesigns } from './designLinks';
import { scanInstances } from './instanceLinks';
import { scanRules } from './ruleLinks';
import { scanSessions } from './sessionLinks';
import { SqliteLinkCollector } from './sqliteLinkCollector';
import { SqliteLinkReader } from './sqliteLinkReader';
import {
  type ISqliteLinkHandles,
  type ISqliteLinkInventory,
  type ISqliteRecordRef,
  SQLITE_LINK_INVENTORY_FORMAT,
  SqliteLinkSeverity,
  SqliteLinkStatus,
  SqliteLinkStore,
} from './sqliteLinkTypes';

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const refOrder = (ref: ISqliteRecordRef) =>
  `${ref.store}\u0000${ref.table}\u0000${ref.key}`;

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

export function inventorySqliteLinks(
  handles: ISqliteLinkHandles,
): ISqliteLinkInventory {
  const { campaign: campaignDb, matches: matchDb } = handles;
  if (!campaignDb && !matchDb)
    throw new Error('Supply a campaign or match handle');
  if (campaignDb && campaignDb === matchDb)
    throw new Error('The campaign and match stores need separate handles');
  for (const db of [campaignDb, matchDb])
    if (db && !db.open) throw new Error('Every supplied handle must be open');

  const campaign = campaignDb
    ? new SqliteLinkReader(SqliteLinkStore.Campaign, campaignDb)
    : null;
  const matches = matchDb
    ? new SqliteLinkReader(SqliteLinkStore.Matches, matchDb)
    : null;
  const out = new SqliteLinkCollector();
  const empty = { rows: new Map(), parsed: new Map() };

  let designs = {
    identities: [] as ISqliteLinkInventory['designs'][number][],
    index: { designs: new Map(), versions: new Map() },
  };
  let constructions: ISqliteLinkInventory['constructions'][number][] = [];
  let campaigns: ReturnType<typeof scanCampaigns> = empty;
  let instances: ReturnType<typeof scanInstances> = { units: [], pilots: [] };
  if (campaign) {
    designs = scanDesigns(campaign, out);
    constructions = scanConstructions(campaign, designs.index, out);
    campaigns = scanCampaigns(campaign, out);
    linkCampaignMembers(campaign, campaigns, designs.index, out);
    instances = scanInstances(campaign, designs.index, campaigns, out);
    scanSessions(campaign, campaigns, out);
    scanRules(campaign, campaigns, out);
  }
  const battles = scanBattles(campaign, matches, campaigns, out);

  const readers = [campaign, matches].filter(
    (reader): reader is SqliteLinkReader => reader !== null,
  );
  const links = [...out.links].sort(
    (a, b) =>
      compare(a.kind, b.kind) ||
      compare(refOrder(a.from), refOrder(b.from)) ||
      compare(a.field, b.field) ||
      compare(a.targetId, b.targetId),
  );
  const findings = [...out.findings].sort(
    (a, b) => compare(a.code, b.code) || compare(a.detail, b.detail),
  );
  const body = {
    format: SQLITE_LINK_INVENTORY_FORMAT,
    stores: readers.map((reader) => reader.store),
    tables: readers
      .flatMap((reader) => reader.digestsRead())
      .sort((a, b) => compare(a.store, b.store) || compare(a.table, b.table)),
    absentTables: readers
      .flatMap((reader) =>
        reader.absentTables().map((table) => ({ store: reader.store, table })),
      )
      .sort((a, b) => compare(a.store, b.store) || compare(a.table, b.table)),
    designs: [...designs.identities].sort((a, b) =>
      compare(a.designId, b.designId),
    ),
    constructions,
    campaigns: [...campaigns.parsed.values()]
      .map((entry) => entry.identity)
      .sort((a, b) => compare(a.campaignId, b.campaignId)),
    unitInstances: [...instances.units].sort((a, b) =>
      compare(a.instanceId, b.instanceId),
    ),
    pilotInstances: [...instances.pilots].sort((a, b) =>
      compare(a.pilotInstanceId, b.pilotInstanceId),
    ),
    battles,
    links,
    findings,
    counts: {
      links: tally(
        Object.values(SqliteLinkStatus),
        links.map((link) => link.status),
      ),
      findings: tally(
        Object.values(SqliteLinkSeverity),
        findings.map((finding) => finding.severity),
      ),
    },
  } as const;
  return { ...body, inventoryHash: sha256Hex(canonicalJson(body)) };
}
