import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { PhaseAdvanceControlProps } from '../TacticalTurnRail.types';

import { PhaseAdvanceControl } from '../TacticalTurnRail.advance';

function control(
  overrides: Partial<PhaseAdvanceControlProps> = {},
): PhaseAdvanceControlProps {
  return {
    label: 'Lock Movement',
    hotkey: 'Enter',
    disabled: false,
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
        control={control({
          label: 'Lock Shooting',
          disabled: true,
          disabledReason:
            'Resolve required actions before advancing: Atlas: fire',
        })}
      />,
    );

    expect(lockButton()).toBeDisabled();
    expect(lockButton()).not.toHaveClass('bg-tactical-primary');
    expect(lockButton()).toHaveClass('bg-transparent', 'h-11');
    // A blocked action must not advertise a key that would do nothing.
    expect(lockButton()).not.toHaveAttribute('aria-keyshortcuts');
    expect(within(lockButton()).queryByText('Enter')).toBeNull();
    expect(lockButton()).toHaveAccessibleDescription(
      'Resolve required actions before advancing: Atlas: fire',
    );
  });
});

describe('one press to advance', () => {
  it('is one primary action that names its key in the tooltip', () => {
    render(<PhaseAdvanceControl control={control({ label: 'End Phase' })} />);
    expect(lockButton()).toHaveAttribute('title', 'End Phase (Enter)');
    expect(lockButton()).toHaveAttribute('aria-keyshortcuts', 'Enter');
    expect(lockButton()).toHaveAttribute('data-emphasis', 'primary');
    expect(screen.getAllByRole('button', { name: /End Phase/ })).toHaveLength(
      1,
    );
  });

  it('is a picture where it has one, with its words for screen readers', () => {
    const shown = { label: 'End Turn', icon: 'end-turn' } as const;
    const { rerender } = render(
      <PhaseAdvanceControl control={control(shown)} />,
    );
    const icon = () => lockButton().querySelector('[data-icon-name]');
    expect(icon()).toHaveAttribute('data-icon-name', 'end-turn');
    expect(lockButton()).toHaveAccessibleName('End Turn');
    expect(within(lockButton()).getByText('End Turn')).toHaveClass('sr-only');
    // A wait keeps its words: they say who acts.
    rerender(
      <PhaseAdvanceControl
        control={control({ ...shown, waiting: true, disabled: true })}
        waitingText="Dana’s Turn"
      />,
    );
    expect(icon()).toHaveAttribute('data-icon-name', 'clock');
    expect(screen.getByText('Dana’s Turn')).not.toHaveClass('sr-only');
  });

  it.each(['click', 'Enter'])(
    'advances on the first %s, asking nothing',
    (by) => {
      const onAdvance = jest.fn();
      render(
        <PhaseAdvanceControl
          control={control({ label: 'Lock Shooting', onAdvance })}
        />,
      );
      if (by === 'click') fireEvent.click(lockButton());
      else fireEvent.keyDown(window, { key: 'Enter' });
      expect(onAdvance).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
      expect(lockButton()).toHaveAccessibleName(/^Lock Shooting/);
    },
  );

  it('does nothing while a unit still has to act', () => {
    const onAdvance = jest.fn();
    render(
      <PhaseAdvanceControl control={control({ disabled: true, onAdvance })} />,
    );
    fireEvent.click(lockButton());
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('ignores a held Enter, so one press never runs through two stages', () => {
    const onAdvance = jest.fn();
    render(<PhaseAdvanceControl control={control({ onAdvance })} />);
    fireEvent.keyDown(window, { key: 'Enter', repeat: true });
    expect(onAdvance).not.toHaveBeenCalled();
  });
});
