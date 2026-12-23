/**
 * Pilot careers an unsettled solo battle needs. Settlement
 * (`applySoloBattle`) returns a battle's receipt when one exists. Otherwise
 * it reads, with `PilotRepository.getById`, the career of the pilot of
 * every player unit, and refuses one it cannot read or one whose battle
 * records already credit this battle. Only a settlement credits a battle,
 * and it writes the receipt in the same commit, so a credit without a
 * receipt is never valid. The pilots come from the recorded opening, so a
 * suspended battle is checked against the settlement it will need.
 *
 * These raise no issue:
 * - a settled battle, under its receipt, whatever its pilots now hold;
 * - opponent pilots, which settlement never reads;
 * - records of other battles in the same career.
 *
 * The career is read with the owner's `readPilot` on the link reader's
 * read-only owner handle. Details name the match and pilot ids and the
 * owner's error class only, never career content.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { IGameSession } from '@/types/gameplay';

import { readPilot } from '@/services/pilots/PilotRepository.helpers';
import { GameSide } from '@/types/gameplay';

import type { SqliteHistoryCollector } from './historyCollector';

import {
  type ISqliteLinkRow,
  type SqliteLinkReader,
  text,
} from '../links/sqliteLinkReader';
import { SqliteHistoryIssueCode } from './sqliteHistoryTypes';

/** Only the error class: owner messages can quote stored content. */
function refusedBy(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** Settlement looks its receipt up by match, owner and campaign. */
function hasReceipt(campaign: SqliteLinkReader, battle: ISqliteLinkRow) {
  const cells = battle.cells;
  return campaign
    .table('solo_battle_receipts')
    .rows.some(
      (row) =>
        text(row.cells.match_id) === text(cells.match_id) &&
        text(row.cells.owner_id) === text(cells.owner_id) &&
        text(row.cells.campaign_id) === text(cells.campaign_id),
    );
}

export function inspectSoloPilotCareers(
  campaign: SqliteLinkReader,
  historyId: string,
  battle: ISqliteLinkRow,
  session: IGameSession,
  out: SqliteHistoryCollector,
): void {
  if (hasReceipt(campaign, battle)) return;
  const matchId = text(battle.cells.match_id) ?? '';
  const db = campaign.ownerReadHandle();
  const pilots = session.units
    .filter((unit) => unit.side === GameSide.Player)
    .map((unit) => unit.pilotRef ?? '');
  for (const pilotId of [...new Set(pilots)].sort()) {
    const issue = (code: SqliteHistoryIssueCode, detail: string) =>
      out.issue(historyId, code, [battle.ref], detail);
    let credited: boolean;
    try {
      const pilot = pilotId ? readPilot(db, pilotId) : null;
      if (!pilot) {
        issue(
          SqliteHistoryIssueCode.PilotCareerUnreadable,
          `battle ${matchId} names pilot ${pilotId || '(none)'}, which has no career record`,
        );
        continue;
      }
      // The expression settlement evaluates, so it fails the same way.
      credited = !!pilot.battleRecords?.some((row) => row.matchId === matchId);
    } catch (error) {
      issue(
        SqliteHistoryIssueCode.PilotCareerUnreadable,
        `the career of pilot ${pilotId} in battle ${matchId} cannot be read (${refusedBy(error)})`,
      );
      continue;
    }
    if (credited)
      issue(
        SqliteHistoryIssueCode.PilotCareerCredited,
        `pilot ${pilotId} already credits battle ${matchId}, which has no settlement receipt`,
      );
  }
}
