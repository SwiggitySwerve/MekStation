/**
 * Compare a completed settlement with its own battle. For an unsettled
 * battle, check the inputs the settlement owner will need on this copy.
 * No result is published and no campaign state is advanced.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  campaignRosterDeltas,
  type ICampaignBattle,
  type ICampaignBattleOutcome,
} from '@/lib/campaign/battle/campaignBattle';
import { attributeSoloDeployment } from '@/lib/campaign/battle/planSoloSettlement';
import { soloSettlementDesignDigest } from '@/lib/campaign/battle/soloSettlementDesign';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { deriveUnitCombatDeltas } from '@/lib/combat/outcome/combatOutcome';
import { storedSoloOwnerId } from '@/services/campaignPersistence/SoloCampaignStore';
import { readSoloSettlement } from '@/services/campaignPersistence/SoloSettlementStore';
import { battleResultForSide } from '@/types/gameplay/BattleResult';

import {
  type ISqliteLinkRow,
  parseJsonObject,
  type SqliteLinkReader,
  text,
} from '../links/sqliteLinkReader';
import { SqliteHistoryIssueCode } from './sqliteHistoryTypes';

export function checkSoloSettlement(
  campaign: SqliteLinkReader,
  row: ISqliteLinkRow,
  battle: ICampaignBattle,
  digest: string,
  completed: ICampaignBattleOutcome | undefined,
): SqliteHistoryIssueCode | undefined {
  const db = campaign.ownerReadHandle();
  const { id: matchId, config } = battle.session;
  const campaignId = config.campaignId;
  const mismatch = SqliteHistoryIssueCode.SettlementMismatch;
  if (!campaignId) return mismatch;
  const source = campaign
    .table('campaigns')
    .rows.find((entry) => text(entry.cells.id) === campaignId);
  const record = parseJsonObject<SerializedCampaign>(
    text(source?.cells.payload) ?? null,
  );
  if (!record?.body) return mismatch;
  const { body } = record;
  try {
    const owner = storedSoloOwnerId(db, campaignId);
    if (!owner || owner !== text(row.cells.owner_id)) return mismatch;
    const applied = isBattleOutcomeApplied(body, matchId);
    const receipt = campaign.has('solo_battle_receipts')
      ? readSoloSettlement(db, owner, campaignId, matchId, digest, applied)
      : undefined;
    if (receipt) {
      // The roster can change after settlement. Compare the receipt only
      // with the participants and result of the recorded battle.
      if (
        !completed ||
        receipt.result !==
          battleResultForSide(completed.combat.report.winner) ||
        !isDeepStrictEqual(
          [...receipt.unitIds].sort(),
          completed.roster.map((d) => d.rosterUnitId).sort(),
        ) ||
        !isDeepStrictEqual(
          [...receipt.pilotIds].sort(),
          completed.roster.map((d) => d.pilotRef).sort(),
        )
      )
        return mismatch;
      return;
    }
    if (applied) return mismatch;
  } catch {
    // Receipt and schema errors can quote private record values.
    return mismatch;
  }
  try {
    const roster =
      completed?.roster ??
      campaignRosterDeltas(
        battle.deployment,
        deriveUnitCombatDeltas(battle.session),
      );
    const designs = new Map(
      roster.map(({ rosterUnitId }) => [
        rosterUnitId,
        soloSettlementDesignDigest(db, campaignId, body, rosterUnitId),
      ]),
    );
    attributeSoloDeployment(body, battle, { campaignId, roster }, designs);
  } catch {
    return SqliteHistoryIssueCode.DeploymentMismatch;
  }
  return undefined;
}
