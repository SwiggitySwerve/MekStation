/**
 * PosturePalette component tests (task 4.2). Proves rules-derived MP labels, the
 * non-color-only disabled encoding (glyph + sr-only reason), the add-posture
 * dispatch, and that disabled entries do not dispatch.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IPosturePaletteEntry } from '../composer.types';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { PosturePalette } from '../PosturePalette';
import { expectCoarseTouchTarget } from './touchTarget.test-helpers';

function entry(
  overrides: Partial<IPosturePaletteEntry> = {},
): IPosturePaletteEntry {
  return {
    action: 'STAND_UP',
    label: 'Stand Up',
    mpCost: 2,
    disabled: false,
    ...overrides,
  };
}

describe('PosturePalette', () => {
  it('names each posture order on the board, where a phone has no tooltip', () => {
    render(
      <BattleSurface.Provider
        value={{} as React.ContextType<typeof BattleSurface>}
      >
        <PosturePalette
          entries={[
            entry({ action: 'HULL_DOWN', label: 'Hull Down', mpCost: 2 }),
          ]}
          onAddPosture={() => {}}
        />
      </BattleSurface.Provider>,
    );
    expect(screen.getByTestId('posture-action-HULL_DOWN')).toHaveTextContent(
      'Hull Down2',
    );
  });

  it('renders each posture entry with its MP cost', () => {
    render(
      <PosturePalette
        entries={[
          entry({ action: 'STAND_UP', label: 'Stand Up', mpCost: 2 }),
          entry({ action: 'CAREFUL_STAND', label: 'Careful Stand', mpCost: 4 }),
        ]}
        onAddPosture={() => {}}
      />,
    );
    expect(screen.getByTestId('posture-action-STAND_UP')).toHaveAttribute(
      'data-posture-mp',
      '2',
    );
    expect(screen.getByTestId('posture-action-CAREFUL_STAND')).toHaveAttribute(
      'data-posture-mp',
      '4',
    );
  });

  it('names a turn while prone, prices it by hexside and takes it back when pressed again', () => {
    const onAddPosture = jest.fn();
    const onDropProneTurn = jest.fn();
    const palette = (chosen: boolean) => (
      <PosturePalette
        entries={[
          entry({ action: 'TURN_PRONE', label: 'Turn While Prone', mpCost: 0 }),
          entry({ action: 'STAND_UP', label: 'Stand Up', mpCost: 2 }),
        ]}
        onAddPosture={onAddPosture}
        onDropProneTurn={chosen ? onDropProneTurn : undefined}
      />
    );
    const { rerender } = render(palette(false));
    const chip = screen.getByRole('button', {
      name: 'Turn While Prone, 1 MP per hexside',
    });
    expect(chip).toHaveTextContent('Turn While Prone1 MP per hexside');
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(onAddPosture).toHaveBeenCalledWith('TURN_PRONE', 0);

    rerender(palette(true));
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /Stand Up/ })).toBeNull();
    fireEvent.click(chip);
    expect(onDropProneTurn).toHaveBeenCalledTimes(1);
    expect(onAddPosture).toHaveBeenCalledTimes(1);
  });

  it('renders a disabled entry with a non-color-only encoding and does not dispatch', () => {
    const onAddPosture = jest.fn();
    render(
      <PosturePalette
        entries={[
          entry({
            action: 'CAREFUL_STAND',
            mpCost: 4,
            disabled: true,
            disabledReason: 'Needs 4 MP; only 1 MP remains.',
          }),
        ]}
        onAddPosture={onAddPosture}
      />,
    );
    const button = screen.getByTestId('posture-action-CAREFUL_STAND');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    // Non-color-only encoding: a disabled glyph is present alongside the dim.
    expect(
      button.querySelector('[data-posture-disabled-glyph]'),
    ).not.toBeNull();
    fireEvent.click(button);
    expect(onAddPosture).not.toHaveBeenCalled();
  });

  it('shows the empty state when no posture actions are available', () => {
    render(<PosturePalette entries={[]} onAddPosture={() => {}} />);
    expect(
      screen.getByTestId('movement-posture-palette-empty'),
    ).toBeInTheDocument();
  });

  it('keeps every posture chip at 44px for coarse pointers', () => {
    render(
      <PosturePalette
        entries={[
          entry({ action: 'STAND_UP' }),
          entry({ action: 'GO_PRONE', label: 'Go Prone', disabled: true }),
        ]}
        onAddPosture={() => {}}
      />,
    );
    expectCoarseTouchTarget(screen.getByTestId('posture-action-STAND_UP'));
    expectCoarseTouchTarget(screen.getByTestId('posture-action-GO_PRONE'));
  });
});
