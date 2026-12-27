/** Window and battle fixtures the compact-battle board suites share. */
import {
  open,
  playerId,
  opponentId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import {
  GamePhase,
  GameSide,
  MovementType,
  Facing,
  type IGameIntent,
} from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

export function size(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}

export function reach(phase: GamePhase, actor = playerId) {
  let battle = open({ sequencedTurns: true, damaged: false, mapRadius: 4 });
  for (let i = 0; i < 30; i++) {
    const active = campaignActivation(battle.session);
    if (battle.session.currentState.phase === phase && active === actor)
      return battle;
    if (
      phase === GamePhase.PhysicalAttack &&
      active === opponentId &&
      battle.session.currentState.phase === GamePhase.Movement
    ) {
      const { q, r } = battle.session.currentState.units[playerId].position;
      battle = resolveCampaignAction(battle, {
        kind: 'Move',
        unitId: active,
        to: { q, r: r - 1 },
        facing: Facing.South,
        movementType: MovementType.Walk,
      });
      continue;
    }
    battle = resolveCampaignAction(
      battle,
      active
        ? { kind: 'Pass', unitId: active }
        : {
            kind: 'AdvancePhase',
            ...(pendingInitiativeWinner(battle.session)
              ? { firstMover: GameSide.Player }
              : {}),
          },
    );
  }
  throw new Error('Could not reach player activation');
}

export function solo(battle: ICampaignBattle) {
  return {
    ...soloPlayerView(battle),
    busy: false,
    onAction: jest.fn(),
    onSimulate: jest.fn(),
    onOpponent: jest.fn(),
  };
}

export function hosted(battle: ICampaignBattle, side = GameSide.Player) {
  return {
    fitViewport: true,
    mirrorSession: battle.session,
    mirrorEvents: battle.session.events,
    verifiedLocalSide: side,
    playerId: 'seat',
    seats: [],
    status: 'ready' as const,
    pausedInfo: null,
    closedInfo: null,
    intentError: null,
    onClearIntentError: jest.fn(),
    onSendGameIntent: jest.fn<boolean, [IGameIntent]>(() => true),
    playerAdapted:
      side === GameSide.Player
        ? battle.deployment.playerAdapted
        : battle.deployment.opponentAdapted,
  };
}
