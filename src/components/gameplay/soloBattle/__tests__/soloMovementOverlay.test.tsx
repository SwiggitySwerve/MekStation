/**
 * Solo Operations shows the active local mover's walk and run bands, evasion
 * contours from its origin and its pending route in the chosen gait, only
 * while that player can act.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { projectSoloRoster } from '@/lib/battle-session/soloRoster';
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
import { Facing, GamePhase, GameSide, MovementType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { SoloBattleBoard } from '../SoloBattleBoard';
import { MovementControls } from '../SoloBattleControls';
import { soloMovementBands } from '../soloMovementOverlay';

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

describe('soloMovementBands', () => {
  it('bands walk and run together from the mover’s origin, whatever mode is chosen', () => {
    const { session, deployment } = legacyMove;
    const { movementByUnit } = projectSoloRoster(deployment.playerAdapted);
    const cells = soloMovementBands(
      session,
      movementByUnit,
      playerId,
      createRecoveredGridFromSession(session),
    );
    const modes = new Set(cells.map((cell) => cell.mode));
    expect(modes).toEqual(new Set(['walk', 'run']));
    const origin = session.currentState.units[playerId].position;
    const start = cells.find(
      (cell) => coordToKey(cell.hex) === coordToKey(origin),
    );
    expect(start).toMatchObject({ mode: 'walk', evasion: 0 });
    expect(
      cells.some((cell) => cell.edges.some((edge) => edge.kind === 'evasion')),
    ).toBe(true);
  });

  it('draws nothing for a unit this player does not command', () => {
    const { session, deployment } = legacyMove;
    const { movementByUnit } = projectSoloRoster(deployment.playerAdapted);
    expect(
      soloMovementBands(
        session,
        movementByUnit,
        opponentId,
        createRecoveredGridFromSession(session),
      ),
    ).toEqual([]);
  });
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

  it('keeps the bands while the player previews a jump', () => {
    board(legacyMove);
    const jump = screen.queryByRole('radio', { name: /Jump/ });
    if (jump && !(jump as HTMLInputElement).disabled) fireEvent.click(jump);
    expect(screen.getByTestId('movement-band-run')).toBeInTheDocument();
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

describe('Solo Operations move consequences', () => {
  it('states defense, heat and own-fire cost before the order is sent', () => {
    board(legacyMove);
    fireEvent.click(screen.getByRole('radio', { name: /Run/ }));
    const select = screen.getByLabelText('Destination') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: select.options[1].value } });
    const line = screen.getByTestId('solo-move-consequences');
    expect(line).toHaveTextContent(
      /^Heat \+\d+ · Defense \+\d+ · Your fire \+2$/,
    );
    expect(line).toHaveAccessibleDescription(
      /Enemies need \+\d+ to hit this unit\. This unit’s attacks take \+2\./,
    );
  });

  it('warns of each piloting roll with its target number and hazardous hex', () => {
    const { session, deployment } = legacyMove;
    const { movementByUnit } = projectSoloRoster(deployment.playerAdapted);
    const unit = session.currentState.units[playerId];
    const destination = { q: unit.position.q, r: unit.position.r - 1 };
    const chosen = {
      hex: destination,
      mpCost: 2,
      reachable: true,
      movementType: MovementType.Run,
    };
    render(
      <MovementControls
        movement={movementByUnit.get(playerId)!}
        unit={unit}
        movementType={MovementType.Run}
        backward={false}
        onBackward={jest.fn()}
        destinations={[chosen]}
        chosen={chosen}
        facing={Facing.North}
        busy={false}
        onMovementType={jest.fn()}
        onDestination={jest.fn()}
        onFacing={jest.fn()}
        onAction={jest.fn()}
        order={{
          kind: 'accepted',
          mpCost: 2,
          forecast: {
            heatGenerated: 2,
            attackerToHitModifier: 2,
            evasion: 1,
            checks: [
              {
                reason: 'Running on pavement',
                hex: { q: 3, r: -1 },
                step: 1,
                targetNumber: 7,
                additionalModifier: 0,
              },
            ],
          },
        }}
      />,
    );
    expect(screen.getByTestId('solo-move-consequences')).toHaveTextContent(
      'Heat +2 · Defense +1 · Your fire +2',
    );
    expect(
      screen.getByRole('list', { name: 'Piloting rolls' }),
    ).toHaveTextContent(
      'Run: piloting roll at hex 3,-1 (TN 7) — Running on pavement',
    );
  });
});
