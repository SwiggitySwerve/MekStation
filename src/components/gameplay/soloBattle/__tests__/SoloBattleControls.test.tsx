/**
 * The enemy-turn panel says when enemy choices become visible: every
 * declaration stays sealed until its phase closes.
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { OpponentControls } from '../SoloBattleControls';

const noop = (): void => undefined;

describe('OpponentControls reveal guidance', () => {
  it('keeps the sealed wording for legacy turns', () => {
    render(<OpponentControls busy={false} onOpponent={noop} />);
    expect(screen.getByText(/enemy commander decides/).textContent).toBe(
      'The enemy commander decides this activation. Moves and physical attacks stay sealed until their phase ends; weapon attacks stay sealed until all attacks are revealed.',
    );
  });
});
