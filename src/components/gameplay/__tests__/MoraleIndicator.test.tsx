/**
 * Render tests for the MoraleIndicator component.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { GameSide } from '@/types/gameplay';

import { MoraleIndicator } from '../MoraleIndicator';

const SIDES = [GameSide.Player, GameSide.Opponent];

describe('MoraleIndicator', () => {
  it('renders a row per side with the morale level', () => {
    render(
      <MoraleIndicator
        battleMorale={{
          [GameSide.Player]: 'INSPIRED',
          [GameSide.Opponent]: 'BROKEN',
        }}
        sideOrder={SIDES}
        sideLabels={{}}
      />,
    );
    expect(screen.getByTestId('morale-level-player')).toHaveTextContent(
      'Inspired',
    );
    expect(screen.getByTestId('morale-level-opponent')).toHaveTextContent(
      'Broken',
    );
  });
});
