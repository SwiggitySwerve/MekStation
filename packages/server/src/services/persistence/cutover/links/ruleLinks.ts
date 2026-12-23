/**
 * Phase 5 rule evidence in the campaign store: the staged battle-rule
 * decision, SetHouseRules receipts and shared review offers. Decisions and
 * receipts are read through their owners' own readers, on a handle that
 * still refuses any statement that could write, so the inventory applies
 * exactly the owners' consistency rules. Receipt fingerprints and review
 * bindings are private hashes over request and seat identity that SQLite
 * does not hold, so they are carried only inside the table digests.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { ZodError } from 'zod';

import { campaignRuleNotice } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { readRuleReceipt } from '@/services/campaignPersistence/CampaignRuleReceipts';

import type { ICampaignIndex } from './campaignLinks';

import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  ReadOnlyViolation,
  type SqliteLinkReader,
  text,
} from './sqliteLinkReader';
import {
  type ISqliteRecordRef,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

export const RULE_DECISIONS_TABLE = 'campaign_battle_rule_migrations';
export const RULE_RECEIPTS_TABLE = 'solo_rule_receipts';
export const RULE_REVIEWS_TABLE = 'campaign_rule_reviews';

/**
 * An owner read failed. Unreadable rows are unsupported, refused rows are
 * conflicts. Anything else is a fault in this build and is rethrown. The
 * owner's message is not copied, because a schema error can quote values.
 */
function refusal(
  error: unknown,
): readonly [SqliteLinkFindingCode, SqliteLinkSeverity, string] {
  if (error instanceof ZodError || error instanceof SyntaxError)
    return [
      SqliteLinkFindingCode.UnparseableRecord,
      SqliteLinkSeverity.Unsupported,
      'is unreadable',
    ];
  if (
    error instanceof ReadOnlyViolation ||
    error instanceof TypeError ||
    !(error instanceof Error)
  )
    throw error;
  return [
    SqliteLinkFindingCode.RuleRecordInconsistent,
    SqliteLinkSeverity.Conflict,
    'is refused by its owner',
  ];
}

export function scanRules(
  reader: SqliteLinkReader,
  campaigns: ICampaignIndex,
  out: SqliteLinkCollector,
): void {
  const owner = reader.ownerReadHandle();
  const report = (
    error: unknown,
    refs: readonly ISqliteRecordRef[],
    what: string,
  ) => {
    const [code, severity, verdict] = refusal(error);
    out.finding(code, severity, refs, `${what} ${verdict}`);
  };

  const decisions = indexBy(reader.table(RULE_DECISIONS_TABLE).rows, (row) =>
    text(row.cells.campaignId),
  );
  for (const { row, identity, record } of campaigns.parsed.values()) {
    const decision = decisions.get(identity.campaignId);
    if (!record || !decision) continue;
    try {
      campaignRuleNotice(owner, record);
    } catch (error) {
      report(
        error,
        [row.ref, ...decision.map((entry) => entry.ref)],
        `campaign ${identity.campaignId}: the rule decision`,
      );
    }
  }

  for (const row of reader.table(RULE_RECEIPTS_TABLE).rows) {
    const campaignId = text(row.cells.campaign_id) ?? '';
    const commandId = text(row.cells.command_id) ?? '';
    try {
      readRuleReceipt(
        owner,
        campaignId,
        commandId,
        text(row.cells.fingerprint) ?? '',
      );
    } catch (error) {
      report(
        error,
        [row.ref],
        `campaign ${campaignId}: rules receipt ${commandId}`,
      );
    }
  }

  const seat = (row: { cells: Record<string, unknown> }) =>
    JSON.stringify([
      row.cells.campaign_id,
      row.cells.session_id,
      row.cells.participant_id,
    ]);
  const participants = indexBy(
    reader.table('campaign_session_participant').rows,
    seat,
  );
  for (const row of reader.table(RULE_REVIEWS_TABLE).rows)
    out.link({
      kind: SqliteLinkKind.RuleReviewToParticipant,
      from: row.ref,
      field: 'campaign_id+session_id+participant_id',
      targetId: text(row.cells.participant_id) ?? '',
      targets: (participants.get(seat(row)) ?? []).map((target) => target.ref),
      required: true,
    });
}
