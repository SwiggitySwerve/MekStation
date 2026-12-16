/**
 * MvpDisplay empty-state copy.
 *
 * @spec openspec/specs/combat-analytics/spec.md
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type {
  IPostBattleReport,
  IUnitReport,
} from '@/utils/gameplay/postBattleReport';

import { MvpDisplay } from '@/components/gameplay/MvpDisplay';
import { GameSide } from '@/types/gameplay';

function unit(
  unitId: string,
  side: GameSide,
  damageDealt: number,
): IUnitReport {
  return {
    unitId,
    side,
    designation: `${unitId} designation`,
    damageDealt,
    damageReceived: 0,
    kills: 0,
    heatProblems: 0,
    physicalAttacks: 0,
    xpPending: true,
  };
}

function report(
  winner: IPostBattleReport['winner'],
  units: readonly IUnitReport[],
  mvpUnitId: string | null,
): IPostBattleReport {
  return {
    version: 1,
    matchId: 'match-1',
    winner,
    reason: winner === 'draw' ? 'turn_limit' : 'destruction',
    turnCount: 5,
    units,
    mvpUnitId,
    log: [],
  };
}

describe('MvpDisplay', () => {
  it('explains a draw instead of claiming the winning side dealt no damage', () => {
    render(
      <MvpDisplay
        report={report(
          'draw',
          [unit('p1', GameSide.Player, 292), unit('o1', GameSide.Opponent, 35)],
          null,
        )}
      />,
    );

    const empty = screen.getByTestId('mvp-display-empty');
    expect(empty).toHaveTextContent(
      'No MVP — the battle ended in a draw, so neither side won.',
    );
    expect(empty).not.toHaveTextContent('no damage dealt');
  });

  it('keeps the no-damage reason when a side won without dealing damage', () => {
    render(
      <MvpDisplay
        report={report(
          GameSide.Player,
          [unit('p1', GameSide.Player, 0), unit('o1', GameSide.Opponent, 20)],
          null,
        )}
      />,
    );

    expect(screen.getByTestId('mvp-display-empty')).toHaveTextContent(
      'No MVP — no damage dealt by the winning side.',
    );
  });

  it('renders the MVP card for an ordinary win', () => {
    render(
      <MvpDisplay
        report={report(
          GameSide.Player,
          [unit('p1', GameSide.Player, 12)],
          'p1',
        )}
      />,
    );

    expect(screen.queryByTestId('mvp-display-empty')).not.toBeInTheDocument();
    expect(screen.getByTestId('mvp-unit-name')).toHaveTextContent(
      'p1 designation',
    );
    expect(screen.getByTestId('mvp-damage-dealt')).toHaveTextContent('12');
  });
});
