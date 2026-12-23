/**
 * Shared state for the copied-access checks: read-only readers over the
 * two handles, the issue collector, and each campaign's authority as the
 * campaign owner hydrates it with the copy's own host identity.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { CampaignAuthority } from '@/types/campaign/SerializedCampaign';

import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import { readHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';

import {
  type ISqliteLinkRow,
  parseJsonObject,
  SqliteLinkReader,
  text,
} from '../links/sqliteLinkReader';
import { SqliteLinkStore } from '../links/sqliteLinkTypes';
import { sha256Hex } from '../sqlite/sqliteCanonical';
import {
  AccessIssueCode,
  type IAccessIssue,
  type ICopiedAccessHandles,
} from './accessTypes';

/** Tables this proof reads from the campaign store. */
export const CAMPAIGN_ACCESS_TABLES = [
  'campaigns',
  'campaign_host_instance',
  'campaign_grant',
  'campaign_participant_cursor',
  'campaign_session_participant',
  'local_seat_credentials',
  'local_seat_credential_operations',
] as const;

export const MATCH_SESSION_TABLE = 'mp_matches';

export interface ICampaignAccessEntry {
  /** Null when the stored envelope or its authority is unreadable. */
  readonly authority: CampaignAuthority | null;
  readonly instanceId: string | null;
}

export class AccessIssues {
  private readonly byKey = new Map<string, IAccessIssue>();

  /** Records an issue against one row, addressed by a hash of its key. */
  row(code: AccessIssueCode, row: ISqliteLinkRow): void {
    const { store, table, key } = row.ref;
    this.add({
      code,
      store,
      table,
      ref: sha256Hex(`${store}\0${table}\0${key}`),
    });
  }

  /** Records an issue against a named object or group, hashed. */
  named(
    code: AccessIssueCode,
    store: SqliteLinkStore,
    table: string,
    name: string,
  ): void {
    this.add({
      code,
      store,
      table,
      ref: sha256Hex(`${store}\0${table}\0${name}`),
    });
  }

  sorted(): IAccessIssue[] {
    return [...this.byKey.values()].sort((a, b) =>
      compare(
        `${a.store}\0${a.table}\0${a.code}\0${a.ref}`,
        `${b.store}\0${b.table}\0${b.code}\0${b.ref}`,
      ),
    );
  }

  private add(issue: IAccessIssue): void {
    this.byKey.set(`${issue.code}\0${issue.table}\0${issue.ref}`, issue);
  }
}

export const compare = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

export interface IAccessContext {
  readonly campaign: SqliteLinkReader;
  readonly matches: SqliteLinkReader | null;
  readonly issues: AccessIssues;
  /** The copy's durable host identity, read by its owner. */
  readonly hostInstanceId: string | null;
  /** Every stored campaign id, readable or not. */
  readonly campaigns: ReadonlyMap<string, ICampaignAccessEntry>;
  readonly asOfMs: number | null;
}

function indexCampaigns(
  reader: SqliteLinkReader,
  hostInstanceId: string | null,
  issues: AccessIssues,
): Map<string, ICampaignAccessEntry> {
  const campaigns = new Map<string, ICampaignAccessEntry>();
  for (const row of reader.table('campaigns').rows) {
    const id = text(row.cells.id);
    if (id === null) continue;
    const raw = parseJsonObject<unknown>(text(row.cells.payload));
    const hydrated =
      raw === null ? null : hydrateCampaignRecord(raw, hostInstanceId ?? '');
    if (hydrated === null || hydrated.kind !== 'ok') {
      issues.row(AccessIssueCode.CampaignAuthorityUnreadable, row);
      campaigns.set(id, { authority: null, instanceId: null });
      continue;
    }
    campaigns.set(id, {
      authority: hydrated.record.authority,
      instanceId: hydrated.record.instanceId,
    });
  }
  return campaigns;
}

/** Opens readers and indexes campaign authority. Throws only for bad handles. */
export function createAccessContext(
  handles: ICopiedAccessHandles,
): IAccessContext {
  const campaign = new SqliteLinkReader(
    SqliteLinkStore.Campaign,
    handles.campaign,
  );
  const matches = handles.matches
    ? new SqliteLinkReader(SqliteLinkStore.Matches, handles.matches)
    : null;
  const issues = new AccessIssues();
  const hostInstanceId = campaign.has('campaign_host_instance')
    ? readHostInstanceId(campaign.ownerReadHandle())
    : null;
  // Read in full so the table digest enters the proof hash.
  campaign.table('campaign_host_instance');
  const asOfMs = handles.asOf === undefined ? null : Date.parse(handles.asOf);
  if (asOfMs !== null && !Number.isFinite(asOfMs)) {
    throw new TypeError('asOf must be a parseable ISO time');
  }
  return {
    campaign,
    matches,
    issues,
    hostInstanceId,
    campaigns: indexCampaigns(campaign, hostInstanceId, issues),
    asOfMs,
  };
}
