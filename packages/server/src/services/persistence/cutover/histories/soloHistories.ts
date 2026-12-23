/**
 * Solo campaign battle saves. The record owner proves storage integrity,
 * identity and sequence (reviewable); the recovery owner checks the opening,
 * deployment and accepted commands (what a continuation needs). Neither
 * replays the rules. The save's own row and its encounter must name the
 * same campaign, encounter and match as the recorded opening. A completed
 * history may outlive its encounter row; an unfinished one may not.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import type { ICampaignBattleSave } from '@/lib/campaign/battle/campaignBattleRecord';

import {
  campaignOutcome,
  recoverCampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { readCampaignBattleRecord } from '@/lib/campaign/battle/campaignBattleRecord';
import {
  soloEncounterLinkIssue,
  SoloEncounterLinkIssue,
} from '@/lib/campaign/battle/soloEncounterLink';

import type { ISqliteRecordRef } from '../links/sqliteLinkTypes';

import {
  parseJsonObject,
  text,
  type SqliteLinkReader,
} from '../links/sqliteLinkReader';
import { foldedState, openingProvenance } from './battleHistory';
import {
  digestOf,
  refusal,
  type SqliteHistoryCollector,
} from './historyCollector';
import { inspectSoloOperations } from './soloOperationReviews';
import { inspectSoloPilotCareers } from './soloPilotCareers';
import { checkSoloSettlement } from './soloSettlementEvidence';
import {
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistoryProvenance,
  SqliteHistoryState,
} from './sqliteHistoryTypes';

function recordRefusal(error: unknown): SqliteHistoryIssueCode {
  const message = error instanceof Error ? error.message : '';
  if (/sequence/i.test(message)) return SqliteHistoryIssueCode.SequenceInvalid;
  if (/campaign battle record/i.test(message))
    return SqliteHistoryIssueCode.RecordDigestMismatch;
  return SqliteHistoryIssueCode.ReplayRefused;
}

export function inspectSoloHistories(
  campaign: SqliteLinkReader,
  out: SqliteHistoryCollector,
): void {
  // First, so a battle its review cannot settle is never resumable.
  inspectSoloOperations(campaign, out);
  if (!campaign.has('solo_battles')) return;
  const encounters = new Map(
    campaign
      .table('encounters')
      .rows.map((row) => [text(row.cells.id), row] as const),
  );
  for (const row of campaign.table('solo_battles').rows) {
    const matchId = text(row.cells.match_id) ?? '';
    const campaignId = text(row.cells.campaign_id);
    const encounterId = text(row.cells.encounter_id);
    const id = `${SqliteHistoryKind.SoloBattle}:match/${matchId}`;
    const encounter = encounters.get(encounterId);
    const refs: ISqliteRecordRef[] = encounter
      ? [row.ref, encounter.ref]
      : [row.ref];
    const report = (code: SqliteHistoryIssueCode, detail: string) =>
      out.issue(id, code, refs, detail);

    const save = parseJsonObject<ICampaignBattleSave>(text(row.cells.save));
    let battle: ReturnType<typeof readCampaignBattleRecord> | null = null;
    if (!save) {
      report(
        SqliteHistoryIssueCode.RecordUnreadable,
        'save is not a JSON object',
      );
    } else {
      try {
        battle = readCampaignBattleRecord(save);
      } catch (error) {
        report(recordRefusal(error), refusal(error));
      }
    }

    let state = SqliteHistoryState.Unknown;
    let provenance = SqliteHistoryProvenance.NotApplicable;
    let recovered = false;
    if (save && battle) {
      const { session } = battle;
      if (
        session.id !== matchId ||
        session.config.campaignId !== campaignId ||
        session.config.encounterId !== encounterId
      )
        report(
          SqliteHistoryIssueCode.LinkageMismatch,
          'the recorded opening names a different match, campaign or encounter than its row',
        );
      state = foldedState(session.currentState.status);
      provenance = openingProvenance(session.events);
      const link = encounter
        ? {
            gameSessionId: text(encounter.cells.game_session_id),
            status: text(encounter.cells.status),
          }
        : null;
      const linkIssue = soloEncounterLinkIssue(
        link,
        matchId,
        session.currentState.status,
      );
      if (linkIssue === SoloEncounterLinkIssue.MissingEncounter)
        report(
          SqliteHistoryIssueCode.LinkageMismatch,
          `unfinished battle has no encounter row ${encounterId}`,
        );
      else if (linkIssue === SoloEncounterLinkIssue.WrongMatch)
        report(
          SqliteHistoryIssueCode.LinkageMismatch,
          `encounter ${encounterId} does not name match ${matchId}`,
        );
      else if (linkIssue === SoloEncounterLinkIssue.WrongStatus)
        report(
          SqliteHistoryIssueCode.StatusDisagreesWithEvents,
          `encounter ${encounterId} is ${link?.status} but the battle is ${state}`,
        );
      if (provenance === SqliteHistoryProvenance.Missing)
        report(
          SqliteHistoryIssueCode.ProvenanceMissing,
          'the opening records no continuation rules',
        );
      else
        try {
          recoverCampaignBattle(save);
          recovered = true;
        } catch (error) {
          report(SqliteHistoryIssueCode.CommandRecordInvalid, refusal(error));
        }
      let completed: ReturnType<typeof campaignOutcome> | undefined;
      if (state === SqliteHistoryState.Completed)
        try {
          completed = campaignOutcome(battle);
        } catch (error) {
          report(SqliteHistoryIssueCode.OutcomeUnderivable, refusal(error));
        }
      if (recovered && (state === SqliteHistoryState.Suspended || completed)) {
        const issue = checkSoloSettlement(
          campaign,
          row,
          battle,
          save.digest,
          completed,
        );
        if (issue)
          report(
            issue,
            issue === SqliteHistoryIssueCode.DeploymentMismatch
              ? 'The campaign roster, condition or assigned design no longer matches deployment'
              : 'The settlement owner, receipt or credited result disagrees with the battle',
          );
      }
      // Before `resumable`: a battle settlement cannot credit never resumes.
      inspectSoloPilotCareers(campaign, id, row, session, out);
    }

    const linked = !out.issues.some(
      (issue) =>
        issue.historyId === id &&
        issue.code === SqliteHistoryIssueCode.LinkageMismatch,
    );
    const reviewable = battle !== null && linked;
    out.histories.push({
      id,
      kind: SqliteHistoryKind.SoloBattle,
      store: campaign.store,
      streamType: 'match',
      streamId: matchId,
      campaignId,
      encounterId,
      refs,
      state,
      eventCount: battle ? battle.session.events.length : 0,
      eventsSha256: battle && save ? digestOf(save.events) : null,
      headDigest: battle && save ? save.digest : null,
      effectiveBranchId: null,
      effectiveGeneration: null,
      branches: [],
      supersessions: [],
      supersededEventCount: 0,
      reviewable,
      resumable:
        reviewable &&
        recovered &&
        state === SqliteHistoryState.Suspended &&
        !out.blocking(id),
      provenance,
    });
  }
}
