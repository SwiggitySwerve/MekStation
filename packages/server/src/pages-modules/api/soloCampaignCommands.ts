/**
 * Run one validated owner request. Only the source can provide
 * the battle, the campaign and the amounts awarded after combat.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { SoloCommand, SoloReply } from '@/lib/campaign/battle/soloCommand';

import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import { assignSoloPilot } from '@/lib/campaign/authority/soloAssignment';
import { recoverSoloCampaign } from '@/lib/campaign/authority/soloRecovery';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { soloBattleView } from '@/lib/campaign/battle/soloBattleView';
import {
  commitSoloAction,
  simulateSoloBattle,
  stepSoloOpponent,
} from '@/lib/campaign/battle/soloEncounter';
import {
  prepareSoloOperation,
  launchSoloOperation,
  cancelSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import { type ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

export async function executeSoloRequest(
  access: ISoloCampaignAccess,
  command: Exclude<SoloCommand, { kind: 'Begin' }>,
): Promise<{ campaignId: string } | SoloReply> {
  switch (command.kind) {
    case 'Create':
      enrollSoloWorkspace(
        access,
        command.enrollment,
        isCampaignJournalAuthorityEnabled() ? 'journal' : 'snapshot',
      );
      return { campaignId: access.campaignId };
    case 'SetHouseRules':
      executeSoloCampaignCommand(access, command);
      break;
    case 'AssignPilot':
      assignSoloPilot(access, command);
      break;
    case 'Recover':
      recoverSoloCampaign(access, command);
      break;
    case 'Prepare':
      prepareSoloOperation(access, command.input);
      break;
    case 'Cancel':
      cancelSoloOperation(access, command.launchId);
      break;
    case 'Launch':
      return {
        battle: soloBattleView(
          access,
          await launchSoloOperation(access, command.request),
        ),
      };
    case 'Action':
      return {
        battle: soloBattleView(
          access,
          commitSoloAction(
            access,
            command.matchId,
            command.expectedEvents,
            command.action,
          ),
        ),
      };
    case 'StepOpponent':
      return {
        battle: soloBattleView(
          access,
          stepSoloOpponent(access, command.matchId, command.expectedEvents),
        ),
      };
    case 'Simulate':
      return {
        battle: soloBattleView(
          access,
          simulateSoloBattle(access, command.matchId, command.expectedEvents),
        ),
      };
    case 'Apply':
      return { receipt: applySoloBattle(access, command.matchId) };
  }
  return { desk: soloOperationDesk(access) };
}
