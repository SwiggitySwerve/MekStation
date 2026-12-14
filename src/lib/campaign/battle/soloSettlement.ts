/**
 * The local vault, campaign, checkpoint and receipt share one SQLite commit.
 * An interrupted write rolls them all back. A retry after acknowledgement
 * loss returns the original receipt, even after a later battle has settled.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';

import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { planAutoAwards } from '@/lib/campaign/awards/planAutoAwards';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  closeSoloOperation,
  readSoloOperation,
} from '@/services/campaignPersistence/SoloOperationStore';
import {
  installSoloReceipts,
  readSoloSettlement,
  saveSoloSettlement,
} from '@/services/campaignPersistence/SoloSettlementStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getPilotRepository } from '@/services/pilots/PilotRepository';

import { campaignOutcome } from './campaignBattle';
import { planSoloSettlement } from './planSoloSettlement';
import { readSoloBattleForSettlement } from './soloEncounter';

export function applySoloBattle(
  access: ISoloCampaignAccess,
  matchId: string,
): SoloSettlementReceipt {
  const db = soloDatabase();
  return db
    .transaction(() => {
      const { source, battle, digest } = readSoloBattleForSettlement(
        access,
        matchId,
      );
      const { body } = source.record;
      const outcome = campaignOutcome(battle);
      installSoloReceipts(db);
      const original = readSoloSettlement(
        db,
        source.ownerId,
        access.campaignId,
        matchId,
        digest,
        isBattleOutcomeApplied(body, matchId),
      );
      if (original) return original;
      const repository = getPilotRepository();
      const designs = new Map<string, string>();
      const pilots = outcome.roster.map((delta) => {
        const unit = body.rosterProjection?.units.find(
          (u) => u.unitId === delta.rosterUnitId,
        );
        const assigned =
          unit && readAssignedDesign(access.campaignId, unit, db);
        if (assigned?.kind !== 'bound')
          throw new Error('Missing assigned campaign construction');
        designs.set(delta.rosterUnitId, assigned.digest);
        const pilot = delta.pilotRef && repository.getById(delta.pilotRef);
        if (
          !pilot ||
          pilot.battleRecords?.some((row) => row.matchId === matchId)
        )
          throw new Error('Missing or conflicting pilot career record');
        return pilot;
      });
      const settled = planSoloSettlement(
        body,
        battle,
        outcome,
        pilots,
        designs,
        new Date().toISOString(),
      );
      const { plan, receipt } = settled;
      const credited = pilots.map((pilot) => {
        const record = plan.battleRecords.get(pilot.id);
        if (!record) throw new Error('Missing pilot result');
        return {
          ...pilot,
          battleRecords: [...(pilot.battleRecords ?? []), record],
        };
      });
      const grant = plan.effects.awards;
      const awards =
        grant &&
        planAutoAwards({
          campaign: plan.campaign,
          trigger: grant.trigger,
          participantPilotIds: grant.pilotIds,
          roster: settled.updatedRoster,
          pilots: credited,
        });
      for (const pilot of credited) {
        const granted = awards?.get(pilot.id);
        const update = repository.update(pilot.id, {
          battleRecords: pilot.battleRecords,
          ...(granted && { awards: [...granted] }),
        });
        if (!update.success)
          throw new Error(update.error ?? 'Failed to credit pilot');
      }
      saveSoloProgress(db, access, source, settled.body);
      if (findSoloWorkspace(db, access.campaignId)) {
        const staged = readSoloOperation(db, access.campaignId);
        if (!staged || staged.selection.encounterId !== outcome.encounterId)
          throw new Error(
            'Completed battle does not match the reviewed deployment',
          );
        closeSoloOperation(db, access.campaignId, staged.settings.commandId);
      }
      saveSoloSettlement(db, source.ownerId, digest, receipt);
      return receipt;
    })
    .immediate();
}
