/** What the server shows the owner of a solo campaign battle. */
import type { IAdaptedUnit } from '@/engine/types';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IGameSession, IGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

export interface ISoloPlayerView {
  /** The visible history and the state folded from it. */
  readonly session: IGameSession;
  /** The player's own combat profiles. Never the opponent's. */
  readonly playerAdapted: readonly IAdaptedUnit[];
  /** Pending activation in the authoritative battle, or null. */
  readonly activeUnitId: string | null;
  /** The server's event count, for the next stale-action check. */
  readonly expectedEvents: number;
}

export interface ISoloBattleView extends ISoloPlayerView {
  readonly report?: Omit<IPostBattleReport, 'log'>;
  readonly openingState?: IGameState;
  readonly receipt?: SoloSettlementReceipt;
}
