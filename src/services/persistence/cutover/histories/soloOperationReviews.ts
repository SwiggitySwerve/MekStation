/**
 * Open solo operation reviews. A campaign workspace holds at most one open
 * review from preparation until cancellation or settlement. Launch stores
 * the battle under the review's command id, and settlement closes the
 * review only when its selection names the battle's encounter
 * (`applySoloBattle`). The owners read the review (`readSoloOperation`)
 * and decide whether a campaign needs one (`findSoloWorkspace`); both run
 * on the link reader's read-only owner handle.
 *
 * These states raise no issue:
 * - open, not launched: no battle under its command id. Its encounter may
 *   be gone or launched elsewhere, because vault encounters are shared; the
 *   desk then shows the review as unavailable and cancellation recovers it;
 * - open, launched: the battle under its command id names the review's
 *   encounter and has no settlement receipt;
 * - cancelled or settled: closed, and no unsettled battle waits on it;
 * - no workspace: a legacy campaign settles its battles without a review.
 * Settlement reads a workspace battle under the workspace owner, so every
 * unsettled one must be held by that owner. An open review's mission must
 * be the roster's active mission:
 * cancellation requires it and settlement clears only that mission, so any
 * other value leaves the campaign unable to start another operation.
 *
 * Details name campaign, match, encounter and mission ids only. The command
 * id appears only inside the review's and battle's row keys.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';

import type { ISqliteRecordRef } from '../links/sqliteLinkTypes';
import type { SqliteHistoryCollector } from './historyCollector';

import {
  integer,
  type ISqliteLinkRow,
  parseJsonObject,
  type SqliteLinkReader,
  text,
} from '../links/sqliteLinkReader';
import {
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
} from './sqliteHistoryTypes';

/** Issues of a review with no battle yet are filed under this id. */
export function soloOperationHistoryId(campaignId: string): string {
  return `solo-operation:campaign/${campaignId}`;
}

const battleHistoryId = (matchId: string) =>
  `${SqliteHistoryKind.SoloBattle}:match/${matchId}`;

interface ICampaignEnvelope {
  readonly body?: {
    readonly rosterProjection?: { readonly activeMissionId?: unknown };
  };
}

/** The roster's active mission, from the record the solo owners read. */
function activeMission(row: ISqliteLinkRow | undefined): unknown {
  return parseJsonObject<ICampaignEnvelope>(text(row?.cells.payload) ?? null)
    ?.body?.rosterProjection?.activeMissionId;
}

/** Only the error class: owner messages can quote stored content. */
function refusedBy(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

const refsOf = (...rows: (ISqliteLinkRow | undefined)[]): ISqliteRecordRef[] =>
  rows.filter((row): row is ISqliteLinkRow => !!row).map((row) => row.ref);

export function inspectSoloOperations(
  campaign: SqliteLinkReader,
  out: SqliteHistoryCollector,
): void {
  const reviews = campaign.table('solo_operation_reviews').rows;
  const battles = campaign.table('solo_battles').rows;
  if (reviews.length === 0 && battles.length === 0) return;
  const db = campaign.ownerReadHandle();
  const settled = new Set(
    campaign
      .table('solo_battle_receipts')
      .rows.map((row) => text(row.cells.match_id)),
  );
  const campaigns = new Map(
    campaign
      .table('campaigns')
      .rows.map((row) => [text(row.cells.id), row] as const),
  );
  const ofCampaign = (row: ISqliteLinkRow) => text(row.cells.campaign_id);
  const ids = new Set(
    [...reviews, ...battles]
      .map(ofCampaign)
      .filter((id): id is string => id !== null),
  );

  for (const campaignId of [...ids].sort()) {
    const workspace = findSoloWorkspace(db, campaignId);
    const open = reviews.find(
      (row) =>
        ofCampaign(row) === campaignId && integer(row.cells.closed) === 0,
    );
    const held = battles.filter((row) => ofCampaign(row) === campaignId);
    const launched = open
      ? held.find(
          (row) => text(row.cells.launch_id) === text(open.cells.command_id),
        )
      : undefined;
    const matchId = launched ? (text(launched.cells.match_id) ?? '') : null;
    const historyId =
      matchId !== null
        ? battleHistoryId(matchId)
        : soloOperationHistoryId(campaignId);
    const issue = (
      code: SqliteHistoryIssueCode,
      refs: ISqliteRecordRef[],
      detail: string,
    ) => out.issue(historyId, code, refs, detail);

    if (open) {
      let review: ReturnType<typeof readSoloOperation>;
      try {
        review = readSoloOperation(db, campaignId);
      } catch (error) {
        issue(
          SqliteHistoryIssueCode.OperationUnreadable,
          refsOf(open, launched),
          `readSoloOperation refuses the open review of campaign ${campaignId} (${refusedBy(error)})`,
        );
      }
      if (review && matchId !== null && settled.has(matchId))
        issue(
          SqliteHistoryIssueCode.OperationMismatch,
          refsOf(open, launched),
          `battle ${matchId} is settled but its review is still open`,
        );
      else if (review) {
        const { encounterId, missionId } = review.selection;
        const battleEncounter = launched
          ? text(launched.cells.encounter_id)
          : encounterId;
        if (encounterId !== battleEncounter)
          issue(
            SqliteHistoryIssueCode.OperationMismatch,
            refsOf(open, launched),
            `the open review names encounter ${encounterId} but battle ${matchId} is encounter ${battleEncounter}`,
          );
        const row = campaigns.get(campaignId);
        if (activeMission(row) !== missionId)
          issue(
            SqliteHistoryIssueCode.OperationMismatch,
            refsOf(open, row),
            `the roster's active mission is not the reviewed mission ${missionId}`,
          );
      }
    }

    // Settlement reads a workspace battle under the workspace owner, then
    // closes the open review that names it.
    if (!workspace) continue;
    for (const row of held) {
      const id = text(row.cells.match_id) ?? '';
      if (settled.has(id)) continue;
      if (text(row.cells.owner_id) !== workspace.ownerId)
        out.issue(
          battleHistoryId(id),
          SqliteHistoryIssueCode.OperationMismatch,
          refsOf(row),
          `battle ${id} is not held by the owner of campaign ${campaignId}`,
        );
      else if (row !== launched)
        out.issue(
          battleHistoryId(id),
          SqliteHistoryIssueCode.OperationMissing,
          refsOf(row, open),
          open
            ? `battle ${id} is unsettled and the open review belongs to another launch`
            : `battle ${id} is unsettled and campaign ${campaignId} has no open review`,
        );
    }
  }
}
