/**
 * Solo Operations shows the active local mover's walk and run bands, evasion
 * contours from its origin and its pending route in the chosen gait, only
 * while that player can act.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { GamePhase, GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { SoloBattleBoard } from '../SoloBattleBoard';

function drive(
  battle: ICampaignBattle,
  stop: (battle: ICampaignBattle) => boolean,
): ICampaignBattle {
  for (let step = 0; step < 80; step += 1) {
    if (stop(battle)) return battle;
    const active = campaignActivation(battle.session);
    battle = resolveCampaignAction(
      battle,
      active
        ? { kind: 'Pass', unitId: active }
        : pendingInitiativeWinner(battle.session)
          ? { kind: 'AdvancePhase', firstMover: GameSide.Player }
          : { kind: 'AdvancePhase' },
    );
  }
  throw new Error('The battle never reached the requested activation');
}

const at =
  (phase: GamePhase, unitId: string) =>
  ({ session }: ICampaignBattle) =>
    session.currentState.phase === phase &&
    campaignActivation(session) === unitId;

function board(battle: ICampaignBattle, activeUnitId?: string | null) {
  return render(
    <SoloBattleBoard
      session={battle.session}
      playerAdapted={battle.deployment.playerAdapted}
      activeUnitId={
        activeUnitId === undefined
          ? campaignActivation(battle.session)
          : activeUnitId
      }
      busy={false}
      onAction={jest.fn()}
      onOpponent={jest.fn()}
      onSimulate={jest.fn()}
    />,
  );
}

let legacyMove: ICampaignBattle;
let sequencedMove: ICampaignBattle;
let enemyMove: ICampaignBattle;
let playerFire: ICampaignBattle;

beforeAll(() => {
  const legacy = open({ damaged: false, mapRadius: 9 });
  legacyMove = drive(legacy, at(GamePhase.Movement, playerId));
  enemyMove = drive(legacy, at(GamePhase.Movement, opponentId));
  playerFire = drive(legacy, at(GamePhase.WeaponAttack, playerId));
  sequencedMove = drive(
    open({ damaged: false, mapRadius: 9, sequencedTurns: true }),
    at(GamePhase.Movement, playerId),
  );
});

describe('Solo Operations movement overlay', () => {
  it('shows walk, run and evasion contours for the active local mover', () => {
    board(legacyMove);
    const bands = screen.getByTestId('movement-bands');
    expect(within(bands).getByTestId('movement-band-walk')).toBeInTheDocument();
    expect(within(bands).getByTestId('movement-band-run')).toBeInTheDocument();
    expect(
      within(bands).getByTestId('movement-band-evasion'),
    ).toBeInTheDocument();
  });

  it.each([
    ['an enemy activation', () => enemyMove, undefined],
    ['a weapon phase', () => playerFire, undefined],
    ['a pause between activations', () => legacyMove, null],
  ])('draws no bands during %s', (_label, battle, active) => {
    board(battle(), active);
    expect(screen.queryByTestId('movement-bands')).toBeNull();
  });

  it('previews the active unit’s pending route in the chosen gait, even while another unit is inspected', () => {
    board(sequencedMove);
    const { q, r } =
      sequencedMove.session.currentState.units[playerId].position;
    fireEvent.click(screen.getByTestId(`hex-${q}-${r - 2}`));
    fireEvent.click(screen.getByTestId('budget-option-run'));
    fireEvent.click(screen.getByTestId('unit-token-' + opponentId));
    expect(screen.getByTestId('compact-panel')).toHaveAttribute(
      'data-battle-panel',
      'unit',
    );
    const arrow = screen.getByTestId('movement-arrow');
    expect(arrow).toHaveAttribute('data-unit-id', playerId);
    expect(arrow).toHaveAttribute('data-state', 'pending');
    expect(arrow).toHaveAttribute('data-mode', 'run');
  });
});
