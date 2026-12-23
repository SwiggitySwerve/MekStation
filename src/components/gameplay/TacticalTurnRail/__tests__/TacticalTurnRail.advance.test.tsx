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
describe('one press to advance', () => {
  it.each(['click', 'Enter'])(
    'advances on the first %s, asking nothing',
    (by) => {
      const onAdvance = jest.fn();
      render(
        <PhaseAdvanceControl
          control={control({ label: 'Lock shooting', onAdvance })}
        />,
      );
      if (by === 'click') fireEvent.click(lockButton());
      else fireEvent.keyDown(window, { key: 'Enter' });
      expect(onAdvance).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
      expect(lockButton()).toHaveAccessibleName(/^Lock shooting/);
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
