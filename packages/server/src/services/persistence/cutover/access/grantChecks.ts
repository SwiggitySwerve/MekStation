/**
 * Host, campaign authority, grant and delivery-cursor checks on the
 * campaign copy. Grants are read by `SQLiteCampaignGrantStore` through
 * the read-only owner handle; campaign authority comes from the context.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import Database from 'better-sqlite3';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';

import { evaluateSourceMutationGate } from '@/lib/campaign/authority/campaignAuthority';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';

import { CAMPAIGN_GRANTS_MIGRATION } from '../../SQLiteService.campaignGrants.migration';
import { LOCAL_SEAT_CREDENTIALS_MIGRATION } from '../../SQLiteService.localSeatCredentials.migration';
import { CAMPAIGN_SESSION_PARTICIPANTS_MIGRATION } from '../../SQLiteService.sessionParticipants.migration';
import { readOnlyStatement, text } from '../links/sqliteLinkReader';
import { SqliteLinkStore } from '../links/sqliteLinkTypes';
import { type IAccessContext } from './accessContext';
import { AccessIssueCode, type ICopiedAccessCounts } from './accessTypes';

interface IGuard {
  readonly name: string;
  readonly tableName: string;
  readonly sql: string;
}

function guardDefinitions(db: Database.Database): IGuard[] {
  return readOnlyStatement(
    db,
    `SELECT name, tbl_name AS tableName, sql FROM main.sqlite_schema
     WHERE type IN ('index', 'trigger') AND sql IS NOT NULL`,
  ).all() as IGuard[];
}

/** Derive the exact write guards from their migrations on a private handle.
 * A same-named no-op trigger or non-unique index is a changed guard.
 */
export function checkAccessGuards(context: IAccessContext): void {
  const expected = new Database(':memory:');
  try {
    for (const migration of [
      CAMPAIGN_GRANTS_MIGRATION,
      CAMPAIGN_SESSION_PARTICIPANTS_MIGRATION,
      LOCAL_SEAT_CREDENTIALS_MIGRATION,
    ])
      expected.exec(migration.up);
    const present = new Map(
      guardDefinitions(context.campaign.handle).map((row) => [
        row.name,
        row.sql,
      ]),
    );
    for (const { name, tableName, sql } of guardDefinitions(expected)) {
      if (
        !/^CREATE (TRIGGER|UNIQUE INDEX) /i.test(sql) ||
        !context.campaign.has(tableName)
      )
        continue;
      const actual = present.get(name);
      if (actual !== sql)
        context.issues.named(
          actual === undefined
            ? AccessIssueCode.AccessGuardMissing
            : AccessIssueCode.AccessGuardChanged,
          SqliteLinkStore.Campaign,
          tableName,
          name,
        );
    }
  } finally {
    expected.close();
  }
}

/** Host identity and each campaign's stored authority against it. */
export function checkHostAuthority(
  context: IAccessContext,
): ICopiedAccessCounts['campaigns'] {
  const { campaign, campaigns, hostInstanceId, issues } = context;
  if (campaigns.size > 0 && hostInstanceId === null) {
    issues.named(
      AccessIssueCode.HostInstanceMissing,
      SqliteLinkStore.Campaign,
      'campaign_host_instance',
      'campaign_host_instance',
    );
  }
  let source = 0;
  let replica = 0;
  for (const row of campaign.table('campaigns').rows) {
    const entry = campaigns.get(text(row.cells.id) ?? '');
    const authority = entry?.authority;
    if (!authority) continue;
    if (authority.role === 'source') {
      source += 1;
      if (hostInstanceId !== null && entry.instanceId !== hostInstanceId)
        issues.row(AccessIssueCode.SourceInstanceMismatch, row);
    } else {
      replica += 1;
      if (authority.sourceInstanceId === hostInstanceId)
        issues.row(AccessIssueCode.ReplicaSelfSourced, row);
    }
  }
  return { source, replica };
}

export function checkGrants(
  context: IAccessContext,
): ICopiedAccessCounts['grants'] {
  const { campaign, campaigns, issues, asOfMs } = context;
  const store = new SQLiteCampaignGrantStore(campaign.ownerReadHandle());
  const counts = { total: 0, active: 0, revoked: 0, expired: 0 };
  for (const row of campaign.table('campaign_grant').rows) {
    counts.total += 1;
    let grant: ICampaignGrant | null;
    try {
      grant = store.getGrant(text(row.cells.grant_id) ?? '');
    } catch {
      grant = null;
    }
    if (grant === null) {
      issues.row(AccessIssueCode.GrantUnreadable, row);
      continue;
    }
    if (grant.revokedAt !== null) counts.revoked += 1;
    else if (asOfMs !== null && Date.parse(grant.expiresAt) <= asOfMs)
      counts.expired += 1;
    else counts.active += 1;
    const owner = campaigns.get(grant.campaignId);
    if (owner === undefined) {
      issues.row(AccessIssueCode.GrantCampaignMissing, row);
    } else if (evaluateSourceMutationGate(owner.authority).kind !== 'ok') {
      // The same gate the share service applies before issuing.
      issues.row(AccessIssueCode.GrantCampaignNotSource, row);
    }
  }
  return { ...counts, expired: asOfMs === null ? null : counts.expired };
}

/** Each delivery cursor resumes a stored grant for its own participant. */
export function checkCursors(context: IAccessContext): number {
  const { campaign, issues } = context;
  const grants = new Map(
    campaign
      .table('campaign_grant')
      .rows.map((row) => [text(row.cells.grant_id), row.cells]),
  );
  const cursors = campaign.table('campaign_participant_cursor').rows;
  for (const row of cursors) {
    const grant = grants.get(text(row.cells.grant_id));
    if (grant === undefined) {
      issues.row(AccessIssueCode.CursorGrantMissing, row);
    } else if (
      grant.campaign_id !== row.cells.campaign_id ||
      grant.participant_id !== row.cells.participant_id
    ) {
      issues.row(AccessIssueCode.CursorGrantMismatch, row);
    }
  }
  return cursors.length;
}
