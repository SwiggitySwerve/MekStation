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
import {
  activation,
  drive,
} from '@/lib/campaign/battle/__tests__/driveCampaignBattle.test-helpers';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { type ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
import { GamePhase } from '@/types/gameplay';

import { SoloBattleBoard } from '../SoloBattleBoard';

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
  legacyMove = drive(legacy, activation(GamePhase.Movement, playerId));
  enemyMove = drive(legacy, activation(GamePhase.Movement, opponentId));
  playerFire = drive(legacy, activation(GamePhase.WeaponAttack, playerId));
  sequencedMove = drive(
    open({ damaged: false, mapRadius: 9, sequencedTurns: true }),
    activation(GamePhase.Movement, playerId),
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
