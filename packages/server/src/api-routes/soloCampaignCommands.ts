/**
 * Run one validated owner request. Only the source can provide
 * the battle, the campaign and the amounts awarded after combat.
 */
import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
import type {
  SoloCommand,
  SoloReply,
  SoloSignInKind,
} from '@/lib/campaign/battle/soloCommand';

import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import {
  assignSoloPilot,
  reseatSoloCrew,
  unassignSoloPilot,
} from '@/lib/campaign/authority/soloAssignment';
import { decideSoloHeldPeople } from '@/lib/campaign/authority/soloHeldPeople';
import { hireSoloRecruit } from '@/lib/campaign/authority/soloHiring';
import { setSoloOptions } from '@/lib/campaign/authority/soloOptions';
import { recoverSoloCampaign } from '@/lib/campaign/authority/soloRecovery';
import { buySoloUnit } from '@/lib/campaign/authority/soloUnitPurchase';
import {
  chooseSoloWreck,
  sellSoloUnit,
} from '@/lib/campaign/authority/soloUnitSale';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { publishSoloReplay } from '@/lib/campaign/battle/publishSoloReplay';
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

/** Answers a combat command; the command that ends the battle saves its replay. */
async function played(access: ISoloCampaignAccess, battle: ICampaignBattle) {
  await publishSoloReplay(access, battle);
  return { battle: soloBattleView(access, battle) };
}

export async function executeSoloRequest(
  access: ISoloCampaignAccess,
  command: Exclude<SoloCommand, { kind: SoloSignInKind }>,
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
    case 'UnassignPilot':
      unassignSoloPilot(access, command);
      break;
    case 'ReseatCrew':
      reseatSoloCrew(access, command);
      break;
    case 'Hire':
      hireSoloRecruit(access, command);
      break;
    case 'DecideHeldPeople':
      decideSoloHeldPeople(access, command);
      break;
    case 'Buy':
      buySoloUnit(access, command);
      break;
    case 'Sell':
      sellSoloUnit(access, command);
      break;
    case 'ChooseWreck':
      chooseSoloWreck(access, command);
      break;
    case 'SetOptions':
      setSoloOptions(access, command);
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
      return played(
        access,
        commitSoloAction(
          access,
          command.matchId,
          command.expectedEvents,
          command.action,
        ),
      );
    case 'StepOpponent':
      return played(
        access,
        stepSoloOpponent(access, command.matchId, command.expectedEvents),
      );
    case 'Simulate':
      return played(
        access,
        simulateSoloBattle(access, command.matchId, command.expectedEvents),
      );
    case 'Apply':
      return { receipt: applySoloBattle(access, command.matchId) };
  }
  return { desk: soloOperationDesk(access) };
}
