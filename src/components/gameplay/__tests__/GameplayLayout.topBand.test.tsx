/**
 * GameplayTopBand shows morale inside the turn order, not in a separate band.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

import { GameplayTopBand } from '../GameplayLayout.topBand';

function session(withMorale: boolean): IGameSession {
  return {
    units: [],
    config: { turnLimit: 0 },
    currentState: {
      turn: 2,
      phase: GamePhase.Movement,
      units: {},
      ...(withMorale
        ? {
            battleMorale: {
              [GameSide.Player]: 'CONFIDENT',
              [GameSide.Opponent]: 'BROKEN',
            },
          }
        : {}),
    },
  } as unknown as IGameSession;
}

function renderBand(shown: IGameSession): void {
  render(
    <GameplayTopBand
      projection={{
        round: 2,
        phase: GamePhase.Movement,
        fogTurnInProgress: false,
        activeSide: GameSide.Player,
        activeUnitId: null,
        initiativeOrder: [],
        unresolvedUnits: [],
        blockers: [],
      }}
      session={shown}
      shellMode="combat"
      playerSide={GameSide.Player}
      isHiddenFromViewer={() => false}
      selectedUnitId={null}
      onUnitSelect={jest.fn()}
    />,
  );
}

describe('GameplayTopBand morale', () => {
  it('shows morale inside the turn rail', () => {
    renderBand(session(true));
    const rail = screen.getByTestId('tactical-turn-rail');
    expect(within(rail).getByTestId('morale-level-player')).toHaveTextContent(
      'Confident',
    );
  });

  it('shows no morale without battle morale', () => {
    renderBand(session(false));
    expect(screen.queryByTestId('morale-indicator')).toBeNull();
  });
});
