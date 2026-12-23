/**
 * The local vault, campaign, checkpoint and receipt share one SQLite commit.
 * An interrupted write rolls them all back. A retry after acknowledgement
 * loss returns the original receipt, even after a later battle has settled.
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';

import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { planAutoAwards } from '@/lib/campaign/awards/planAutoAwards';
import { planSoloSettlement } from '@/lib/campaign/battle/planSoloSettlement';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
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
import { readSoloBattleForSettlement } from './soloEncounter';
import { soloSettlementDesignDigest } from './soloSettlementDesign';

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
        designs.set(
          delta.rosterUnitId,
          soloSettlementDesignDigest(
            db,
            access.campaignId,
            body,
            delta.rosterUnitId,
          ),
        );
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
      const { plan } = settled;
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
      // A held award is never granted again, so the new ids are the grants.
      const granted = credited.flatMap((pilot) => {
        const held = new Set(pilot.awards?.map((award) => award.awardId));
        return (awards?.get(pilot.id) ?? [])
          .filter((award) => !held.has(award.awardId))
          .map(({ awardId }) => ({ awardId, personName: pilot.name }));
      });
      const receipt = granted.length
        ? { ...settled.receipt, awards: granted }
        : settled.receipt;
      for (const pilot of credited) {
        const updatedAwards = awards?.get(pilot.id);
        const update = repository.update(pilot.id, {
          battleRecords: pilot.battleRecords,
          ...(updatedAwards && { awards: [...updatedAwards] }),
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
