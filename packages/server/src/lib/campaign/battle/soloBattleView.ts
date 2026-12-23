/**
 * Only a completed match gets a review cursor. Its initial state is the
 * server fold of the verified opening. The client can apply subsequent
 * visible events without a seed or an alternative opening validator.
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import {
  soloPlayerView,
  type ISoloPlayerView,
} from '@/lib/campaign/battle/soloPlayerView';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { readSoloSettlement } from '@/services/campaignPersistence/SoloSettlementStore';
import { GameStatus, type IGameState } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import { soloDatabase, readSoloAuthority } from '../authority/soloAuthority';
import { assertSoloWorkspace } from '../authority/soloWorkspace';
import {
  campaignOutcome,
  saveCampaignBattle,
  type ICampaignBattle,
} from './campaignBattle';
import { readSoloBattleSnapshot } from './soloEncounter';

export interface ISoloBattleView extends ISoloPlayerView {
  readonly report?: Omit<IPostBattleReport, 'log'>;
  readonly openingState?: IGameState;
  readonly receipt?: SoloSettlementReceipt;
}

/** A GET reads the verified match and its receipt in one snapshot. An action
 * can project its own result without loading the full history a second time. */
export function soloBattleView(
  access: ISoloCampaignAccess,
  input: ICampaignBattle | string,
): ISoloBattleView {
  const db = soloDatabase();
  const { battle, receipt } = db
    .transaction(() => {
      const ownerId = assertSoloWorkspace(access);
      const result =
        typeof input === 'string'
          ? readSoloBattleSnapshot(access, input)
          : { battle: input };
      const { battle } = result;
      const { session } = battle;
      if (session.config.campaignId !== access.campaignId)
        throw new Error('Battle belongs to a different campaign');
      if (session.currentState.status !== GameStatus.Completed)
        return { battle, receipt: undefined };
      const source =
        'source' in result ? result.source : readSoloAuthority(db, access);
      const digest =
        'digest' in result ? result.digest : saveCampaignBattle(battle).digest;
      const applied = isBattleOutcomeApplied(source.record.body, session.id);
      return {
        battle,
        receipt: readSoloSettlement(
          db,
          ownerId,
          access.campaignId,
          session.id,
          digest,
          applied,
        ),
      };
    })
    .deferred();
  const { session } = battle;
  const view = soloPlayerView(battle);
  if (session.currentState.status !== GameStatus.Completed) return view;
  const { log: _privateLog, ...report } = campaignOutcome(battle).combat.report;
  return {
    ...view,
    report,
    openingState: deriveState(session.id, session.events.slice(0, 1)),
    receipt,
  };
}
