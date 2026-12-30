/**
 * PosturePalette component tests (task 4.2). Proves rules-derived MP labels, the
 * reason of a disabled order (tooltip + sr-only reason), the add-posture
 * dispatch, and that disabled entries do not dispatch.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IPosturePaletteEntry } from '../composer.types';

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
  it.each([
    ['STAND_UP', 'Stand Up', 'stand-up'],
    ['CAREFUL_STAND', 'Careful Stand', 'careful-stand'],
    ['GO_PRONE', 'Go Prone', 'go-prone'],
    ['HULL_DOWN', 'Hull Down', 'hull-down'],
    ['EVADE', 'Evade', 'evade'],
  ] as const)(
    'shows %s as its own picture with its name and price behind it',
    (action, label, icon) => {
      render(
        <PosturePalette
          entries={[entry({ action, label, mpCost: 2 })]}
          onAddPosture={() => {}}
        />,
      );
      const order = screen.getByTestId(`posture-action-${action}`);
      expect(order).toHaveTextContent(/^$/);
      expect(order.querySelector(`[data-icon-name="${icon}"]`)).not.toBeNull();
      expect(order).toHaveAccessibleName(`${label}, 2 MP`);
      expect(order).toHaveAttribute('title', `${label} · 2 MP`);
    },
  );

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
    const drop = jest.fn();
    const palette = (chosen: boolean) => (
      <PosturePalette
        entries={[
          entry({ action: 'TURN_PRONE', label: 'Turn While Prone', mpCost: 0 }),
          entry({ action: 'STAND_UP', label: 'Stand Up', mpCost: 2 }),
        ]}
        onAddPosture={onAddPosture}
        dropOf={(action) =>
          chosen && action === 'TURN_PRONE' ? drop : undefined
        }
      />
    );
    const { rerender } = render(palette(false));
    const chip = screen.getByRole('button', {
      name: 'Turn While Prone, 1 MP per hexside',
    });
    expect(chip).toHaveAttribute(
      'title',
      'Turn While Prone · 1 MP per hexside',
    );
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(onAddPosture).toHaveBeenCalledWith('TURN_PRONE', 0);

    rerender(palette(true));
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /Stand Up/ })).toBeNull();
    fireEvent.click(chip);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(onAddPosture).toHaveBeenCalledTimes(1);
  });

  it('marks every drafted posture as chosen beside the others, and a second press takes it back', () => {
    const onAddPosture = jest.fn();
    const drop = jest.fn();
    render(
      <PosturePalette
        entries={[
          // What is left of the move no longer pays for it: it is drafted.
          entry({ action: 'HULL_DOWN', label: 'Hull Down', disabled: true }),
          entry({ action: 'GO_PRONE', label: 'Go Prone', mpCost: 1 }),
        ]}
        onAddPosture={onAddPosture}
        dropOf={(action) =>
          action === 'HULL_DOWN' ? () => drop(action) : undefined
        }
      />,
    );
    const chosen = screen.getByRole('button', { name: 'Hull Down, 2 MP' });
    expect(chosen).toBeEnabled();
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(chosen).toHaveClass('focus-visible:ring-tactical-text-strong');
    expect(chosen.className).not.toContain('tactical-primary');
    const other = screen.getByRole('button', { name: 'Go Prone, 1 MP' });
    expect(other).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chosen);
    expect(drop.mock.calls).toEqual([['HULL_DOWN']]);
    expect(onAddPosture).not.toHaveBeenCalled();
    fireEvent.click(other);
    expect(onAddPosture).toHaveBeenCalledWith('GO_PRONE', 1);
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it('says why a drafted posture clashes with the route behind its picture only, and still takes it back', () => {
    const drop = jest.fn();
    const refusal = 'Careful stand ends the move. Remove the route.';
    render(
      <PosturePalette
        entries={[
          entry({ action: 'CAREFUL_STAND', label: 'Careful Stand' }),
          entry({ action: 'GO_PRONE', label: 'Go Prone', mpCost: 1 }),
          entry({ action: 'EVADE', label: 'Evade', mpCost: 0 }),
        ]}
        onAddPosture={() => {}}
        dropOf={(action) =>
          action === 'CAREFUL_STAND' || action === 'EVADE' ? drop : undefined
        }
        refusal={refusal}
      />,
    );
    const refused = screen.getByTestId('posture-action-CAREFUL_STAND');
    expect(refused).toHaveTextContent(/^$/);
    expect(refused).toHaveAttribute('title', `Careful Stand · ${refusal}`);
    expect(refused).toHaveAccessibleName(`Careful Stand, 2 MP. ${refusal}`);
    // Neither an order nobody drafted nor evading, which goes with any route.
    expect(screen.getAllByTestId('order-refused')).toHaveLength(1);
    expect(refused).toContainElement(screen.getByTestId('order-refused'));
    for (const action of ['GO_PRONE', 'EVADE'])
      expect(
        screen.getByTestId(`posture-action-${action}`),
      ).not.toHaveAccessibleName(expect.stringContaining(refusal));

    fireEvent.click(refused);
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it('gives the reason of a disabled entry and does not dispatch', () => {
    const onAddPosture = jest.fn();
    render(
      <PosturePalette
        entries={[
          entry({
            action: 'CAREFUL_STAND',
            label: 'Careful Stand',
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
    // Not by the dimmed picture alone: the tooltip and the description say why.
    expect(button).toHaveAttribute(
      'title',
      'Careful Stand · Needs 4 MP; only 1 MP remains.',
    );
    expect(button).toHaveAccessibleDescription(
      'Needs 4 MP; only 1 MP remains.',
    );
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
