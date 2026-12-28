import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  createGameSession,
  canActInPhysicalAttack,
} from '@/utils/gameplay/gameSessionCore';
import { applyUnitEjected } from '@/utils/gameplay/gameState/unitExitState';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';

function ejectedSession(
  phase: GamePhase,
  teammate: Partial<IUnitGameState> = {},
): IGameSession {
  const session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'p1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'p2',
        name: 'Locust',
        side: GameSide.Player,
        unitRef: 'locust-lct-1v',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'o1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-3',
        gunnery: 4,
        piloting: 5,
      },
    ],
  );
  return {
    ...session,
    currentState: applyUnitEjected(
      {
        ...session.currentState,
        status: GameStatus.Active,
        phase,
        firstMover: GameSide.Player,
        units: {
          ...session.currentState.units,
          p2: { ...session.currentState.units.p2, ...teammate },
        },
      },
      {
        unitId: 'p1',
        turn: session.currentState.turn,
        reason: 'player_declared',
      },
    ),
  };
}

describe('networked ejection eligibility', () => {
  it.each([
    [['no_eject'], 0],
    [[], 1],
  ])('offers Eject only to a pilot who can: %j', (unitQuirks, buttons) => {
    const session = ejectedSession(GamePhase.Movement, { unitQuirks });
    render(
      <NetworkedActionBar
        session={session}
        ownership={deriveTurnOwnership(session, GameSide.Player)}
        pickedUnitId="p2"
        paused={false}
        onSendIntent={jest.fn()}
      />,
    );
    expect(screen.queryAllByTestId('eject-button')).toHaveLength(buttons);
  });

  it('gives ownership to the eligible opponent when the surviving teammate is shut down', () => {
    const session = ejectedSession(GamePhase.PhysicalAttack, {
      shutdown: true,
    });
    expect(canActInPhysicalAttack(session, 'o1')).toBe(true);
    expect(deriveTurnOwnership(session, GameSide.Opponent)).toMatchObject({
      activeSide: GameSide.Opponent,
      canAct: true,
    });
    expect(deriveTurnOwnership(session, GameSide.Player).canAct).toBe(false);
  });

  it.each([
    GamePhase.Movement,
    GamePhase.WeaponAttack,
    GamePhase.PhysicalAttack,
  ])('offers no second ejection of a unit that has left, in %s', (phase) => {
    const session = ejectedSession(phase);
    const props = {
      session,
      ownership: deriveTurnOwnership(session, GameSide.Player),
      paused: false,
      onSendIntent: jest.fn(),
    };
    const view = render(<NetworkedActionBar {...props} pickedUnitId="p1" />);
    expect(screen.getByTestId('eject-button')).toBeDisabled();
    view.rerender(<NetworkedActionBar {...props} pickedUnitId="p2" />);
    expect(screen.getByTestId('eject-button')).toBeEnabled();
  });

  it.each([
    [GamePhase.Movement, true],
    [GamePhase.WeaponAttack, true],
    [GamePhase.PhysicalAttack, true],
    [GamePhase.End, false],
  ] as const)('cannot eject in %s (paused: %s)', (phase, paused) => {
    const session = ejectedSession(phase);
    const onSendIntent = jest.fn();
    render(
      <NetworkedActionBar
        session={session}
        ownership={deriveTurnOwnership(session, GameSide.Player)}
        pickedUnitId="p2"
        paused={paused}
        onSendIntent={onSendIntent}
      />,
    );
    const eject = screen.getByTestId('eject-button');
    expect(eject).toBeDisabled();
    fireEvent.click(eject);
    expect(onSendIntent).not.toHaveBeenCalled();
  });
});
