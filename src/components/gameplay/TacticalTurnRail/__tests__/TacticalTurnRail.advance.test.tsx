/**
 * @spec openspec/specs/tactical-map-interface/spec.md
 *   "Phase Progression Controls": Turn rail hosts the single primary advance action
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { PhaseAdvanceControlProps } from '../TacticalTurnRail.types';

import { PhaseAdvanceControl } from '../TacticalTurnRail.advance';

function control(
  overrides: Partial<PhaseAdvanceControlProps> = {},
): PhaseAdvanceControlProps {
  return {
    label: 'Lock movement',
    hotkey: 'Enter',
    disabled: false,
    blockerReasons: [],
    onAdvance: jest.fn(),
    ...overrides,
  };
}

const lockButton = () => screen.getByTestId('sp-advance-phase-button');
const classes = () => Array.from(lockButton().classList);

describe('sequenced lock action styling', () => {
  it('paints a ready lock action in the solid primary accent the moment it enables', () => {
    const { rerender } = render(
      <PhaseAdvanceControl
        control={control({
          disabled: true,
          disabledReason: 'Atlas: move',
        })}
      />,
    );
    rerender(<PhaseAdvanceControl control={control()} />);

    expect(lockButton()).toBeEnabled();
    expect(lockButton()).toHaveClass(
      'bg-tactical-primary',
      'text-tactical-surface',
    );
    expect(lockButton()).not.toHaveClass(
      'bg-transparent',
      'text-tactical-text-muted',
    );
    // A colour transition paints the just-enabled action as a grey,
    // half-faded blend of the disabled outline and the accent.
    expect(
      classes().filter((name) => /(^|:)(transition|duration)/.test(name)),
    ).toEqual([]);
    expect(lockButton()).toHaveAttribute('aria-keyshortcuts', 'Enter');
    expect(lockButton()).toHaveClass('h-11');
  });

  it('keeps a blocked lock action outlined, disabled and explained', () => {
    render(
      <PhaseAdvanceControl
        compact
        control={control({
          label: 'Lock shooting',
          disabled: true,
          disabledReason:
            'Resolve required actions before advancing: Atlas: fire',
        })}
      />,
    );

    expect(lockButton()).toBeDisabled();
    expect(lockButton()).not.toHaveClass('bg-tactical-primary');
    expect(lockButton()).toHaveClass('bg-transparent', 'h-11', 'max-sm:w-11');
    expect(lockButton()).not.toHaveAttribute('aria-keyshortcuts');
    expect(lockButton()).toHaveAccessibleDescription(
      'Resolve required actions before advancing: Atlas: fire',
    );
  });
});

/** @spec openspec/changes/immersive-mobile-battle/specs/mobile-interaction-patterns/spec.md */
describe('in-place compact phase confirmation', () => {
  const prompt = 'Confirm Lock shooting';
  it('keeps the confirm and cancel actions on the board and does not commit on Escape', () => {
    const onAdvance = jest.fn();
    render(
      <PhaseAdvanceControl
        inlineConfirmation
        control={control({
          label: 'Lock shooting',
          requiresConfirmation: true,
          onAdvance,
        })}
      />,
    );
    fireEvent.click(lockButton());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: prompt })).toBeEnabled();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: prompt })).toBeNull();
    expect(lockButton()).toHaveFocus();
    fireEvent.click(lockButton());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onAdvance).not.toHaveBeenCalled();
    fireEvent.click(lockButton());
    fireEvent.click(screen.getByRole('button', { name: prompt }));
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: prompt })).toBeNull();
  });

  it('withdraws an outstanding confirmation if the command gate closes', () => {
    const props = control({
      label: 'Lock shooting',
      requiresConfirmation: true,
    });
    const { rerender } = render(
      <PhaseAdvanceControl inlineConfirmation control={props} />,
    );
    fireEvent.click(lockButton());
    rerender(
      <PhaseAdvanceControl
        inlineConfirmation
        control={{ ...props, disabled: true }}
      />,
    );
    expect(screen.queryByRole('button', { name: prompt })).toBeNull();
    expect(lockButton()).toBeDisabled();
    expect(props.onAdvance).not.toHaveBeenCalled();
  });
});
