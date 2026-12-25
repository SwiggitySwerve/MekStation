/**
 * Corrects a battle the campaign has counted: puts the save from before it
 * back with the corrected result waiting, in one transaction, and brings the
 * pilots' records and the units' designs back with it. The rules are in
 * `battleCorrection.ts`; the kept saves in `CampaignBattleSaves.ts`.
 */
import type Database from 'better-sqlite3';

import type {
  IBattleCorrection,
  ICorrectableBattle,
  ICorrectableUnit,
} from '@/types/campaign/BattleCorrection';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import {
  BattleCorrectionError,
  battleCorrectionLoss,
  battleResultSummary,
  battlesGone,
  campaignBeforeBattle,
  canSpare,
} from '@/lib/campaign/battle/battleCorrection';
import { deriveCoopBattleConsequences } from '@/lib/campaign/coop/reconcileCoopBattle';
import { seatState } from '@/lib/campaign/personnel/vehicleCrew';
import { type SalvageDiceCampaign } from '@/lib/campaign/salvage/salvageEngine';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  dropBattleSaves,
  listCorrectableBattles,
  readSaveBeforeBattle,
  restoreAssignedDesigns,
  restorePilots,
  type ICampaignBattleSave,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  campaignRecordRow,
  type CampaignSaveResult,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { GameSide } from '@/types/gameplay';

import type { ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';

import { getOrCreateHostInstanceId } from '../authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '../authority/campaignRecordJournalSave';
import { resolveCampaignAuthorityFromStores } from '../authority/resolveCampaignAuthorityFromStores';

/** The kept record as this version reads it. */
function savedBody({ record }: ICampaignBattleSave): SerializedCampaignBody {
  const hydrated = hydrateCampaignRecord(record, record.instanceId);
  if (hydrated.kind === 'failed')
    throw new BattleCorrectionError('The save before the battle is damaged.');
  return hydrated.record.body;
}

function describeUnits(
  outcome: IAppliedCombatOutcome,
  saved: SerializedCampaignBody,
): readonly ICorrectableUnit[] {
  const names = new Map(
    outcome.report.units.map((unit) => [unit.unitId, unit.designation]),
  );
  const pilots = new Map(
    saved.rosterProjection?.pilots.map((pilot) => [
      pilot.pilotId,
      pilot.pilotName,
    ]),
  );
  return outcome.unitDeltas.map((delta) => ({
    unitId: delta.unitId,
    name: names.get(delta.unitId) ?? delta.unitRef ?? delta.unitId,
    company: delta.side === GameSide.Player,
    destroyed: delta.destroyed,
    canSpare: canSpare(delta, outcome, saved),
    pilotName: pilots.get(delta.pilotRef ?? delta.unitId) ?? null,
    pilotHits: seatState(delta.pilotState, 0).wounds,
    pilotHitsBefore: delta.openingCondition?.pilotWounds ?? 0,
  }));
}

/** The battles `current` still counts and has a save from before of. */
export function correctableBattles(
  current: SerializedCampaign,
): readonly ICorrectableBattle[] {
  const db = getSQLiteService().getDatabase();
  const { campaignId, body } = current;
  const counted = new Set(body.processedBattleIds ?? []);
  return listCorrectableBattles(db, campaignId).flatMap((matchId) => {
    const save = counted.has(matchId)
      ? readSaveBeforeBattle(db, campaignId, matchId)
      : null;
    const outcome = save?.outcomes.find((one) => one.matchId === matchId);
    if (!save || !outcome) return [];
    const saved = savedBody(save);
    return {
      matchId,
      countedOn: outcome.appliedOn ?? saved.currentDate,
      missionName:
        saved.missions.find(([id]) => id === outcome.contractId)?.[1].name ??
        null,
      result: battleResultSummary(outcome),
      units: describeUnits(outcome, saved),
      lost: battleCorrectionLoss(
        saved,
        body,
        save.outcomes.map((one) => one.matchId),
        matchId,
      ),
    };
  });
}

/**
 * What going back to `save` changes in the salvage pool the players share. A
 * hosted battle's salvage is logged once, just before the battle counts, so
 * the state the campaign goes back to already holds what the first result of
 * the corrected battle brought. It can also hold that of a battle in `gone`
 * which ended at the same moment and counted just after; that is taken out, as
 * long as the campaign keeps the save with its result.
 */
function salvageChange(
  db: Database.Database,
  campaign: SalvageDiceCampaign,
  save: ICampaignBattleSave,
  corrected: ICombatOutcome | undefined,
  gone: readonly string[],
): number {
  const loggedAt = db
    .prepare(
      'SELECT last_stream_revision FROM campaign_combat_outcome_inbox WHERE outcome_id = ?',
    )
    .pluck();
  /** Salvage of this result that the state gone back to holds. */
  const held = (outcome: ICombatOutcome | undefined): number => {
    const revision = outcome && loggedAt.get(outcome.matchId);
    if (!outcome || !revision || Number(revision) > save.journalRevision)
      return 0;
    return deriveCoopBattleConsequences({
      outcome,
      campaign,
      playerSide: GameSide.Player,
      missionPayout: 0,
      designations: {},
    }).salvageValue;
  };
  const resultOf = (id: string, from: ICampaignBattleSave | null) =>
    from?.outcomes.find(({ matchId }) => matchId === id);
  const lost = gone.reduce(
    (sum, id) =>
      sum + held(resultOf(id, readSaveBeforeBattle(db, campaign.id, id))),
    0,
  );
  const first = corrected && resultOf(corrected.matchId, save);
  return held(corrected) - held(first) - lost;
}

export interface ICorrectBattleRequest {
  readonly campaignId: string;
  readonly matchId: string;
  /** Version of the campaign the game master saw. */
  readonly baseVersion: number;
  readonly correction: IBattleCorrection;
  readonly reason: string;
}

/**
 * Goes back and stores the corrected result. The battle counts again when the
 * waiting result is applied, like any finished battle. A campaign saved since
 * the game master looked answers `conflict` and nothing is written.
 */
export async function correctCountedBattle({
  campaignId,
  matchId,
  baseVersion,
  correction,
  reason,
}: ICorrectBattleRequest): Promise<CampaignSaveResult> {
  const db = getSQLiteService().getDatabase();
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok')
    throw new BattleCorrectionError('This campaign cannot be read.');
  const current = stored.record;
  if (current.version !== baseVersion) return { kind: 'conflict', current };
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db, () =>
    new Date().toISOString(),
  );
  const authority = await resolveCampaignAuthorityFromStores(
    {
      readMarker: (id) => readCampaignMigrationMarker(id, db),
      journal: () => journal,
    },
    campaignId,
  );
  if (authority.kind === 'blocked')
    throw new BattleCorrectionError(
      "The campaign's log is damaged, so its battles cannot be corrected.",
    );
  const save = current.body.processedBattleIds?.includes(matchId)
    ? readSaveBeforeBattle(db, campaignId, matchId)
    : null;
  if (!save)
    throw new BattleCorrectionError(
      'There is no save from before this battle.',
    );
  const nowIso = new Date().toISOString();
  const saved = savedBody(save);
  const body = campaignBeforeBattle({
    saved,
    current: current.body,
    outcomes: save.outcomes,
    matchId,
    correction,
    reason,
    nowIso,
  });
  const envelope: SerializedCampaign = { ...current, savedAt: nowIso, body };
  const before = () => restoreAssignedDesigns(db, save);
  const after = () => {
    restorePilots(
      db,
      save,
      new Set([
        ...save.outcomes.map((one) => one.matchId),
        ...lostBattleIds(body),
      ]),
      (current.body.rosterProjection?.pilots ?? []).map(
        ({ pilotId }) => pilotId,
      ),
    );
    dropBattleSaves(db, campaignId, save.record.version);
  };
  const hostInstanceId = getOrCreateHostInstanceId(db);
  if (authority.kind === 'journal') {
    const result = await saveCampaignRecordThroughJournal(journal, {
      purpose: 'checkpoint',
      envelope,
      baseVersion,
      hostInstanceId,
      occurredAt: nowIso,
      goingBack: {
        journalRevision: save.journalRevision,
        before,
        salvageChange: salvageChange(
          db,
          { id: campaignId, rngSeed: body.rngSeed },
          save,
          body.pendingBattleOutcomes?.find((one) => one.matchId === matchId),
          battlesGone(
            saved,
            current.body,
            save.outcomes.map((one) => one.matchId),
          ),
        ),
      },
      alongside: after,
    });
    if (result.kind === 'invalid-campaign-projection')
      throw new Error(`The earlier save does not fit: ${result.reason}`);
    return result;
  }
  return db
    .transaction((): CampaignSaveResult => {
      const plan = campaignRecordRow.plan(
        db,
        envelope,
        baseVersion,
        hostInstanceId,
      );
      if (plan.kind !== 'ok') return plan;
      before();
      campaignRecordRow.write(db, plan.record);
      after();
      return plan;
    })
    .immediate();
}
