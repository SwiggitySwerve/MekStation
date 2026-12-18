/**
 * ActionBar Component Tests
 *
 * @spec openspec/changes/add-gameplay-ui/specs/gameplay-ui/spec.md
 * @spec openspec/specs/camera-controls/spec.md
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import { GamePhase } from '@/types/gameplay';

import { ActionBar } from '../ActionBar';

describe('ActionBar', () => {
  const defaultProps = {
    phase: GamePhase.Movement,
    canUndo: false,
    canAct: true,
    onAction: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should render movement phase actions', () => {
    render(<ActionBar {...defaultProps} />);
    expect(screen.getByText(/Lock Movement/)).toBeInTheDocument();
    expect(screen.getByText(/Undo/)).toBeInTheDocument();
    expect(screen.getByText(/Skip/)).toBeInTheDocument();
  });

  it('should render attack phase actions', () => {
    render(<ActionBar {...defaultProps} phase={GamePhase.WeaponAttack} />);
    expect(screen.getByText(/Lock Attacks/)).toBeInTheDocument();
    expect(screen.getByText(/Clear All/)).toBeInTheDocument();
    expect(screen.getByText(/Skip Attacks/)).toBeInTheDocument();
  });

  it('should call onAction when button clicked', () => {
    const onAction = jest.fn();
    render(<ActionBar {...defaultProps} onAction={onAction} />);

    fireEvent.click(screen.getByText(/Lock Movement/));
    expect(onAction).toHaveBeenCalledWith('lock');
  });

  it('should disable undo when canUndo is false', () => {
    render(<ActionBar {...defaultProps} canUndo={false} />);
    const undoButton = screen.getByText(/Undo/).closest('button');
    expect(undoButton).toBeDisabled();
  });

  it('should enable undo when canUndo is true', () => {
    render(<ActionBar {...defaultProps} canUndo={true} />);
    const undoButton = screen.getByText(/Undo/).closest('button');
    expect(undoButton).not.toBeDisabled();
  });

  it('should disable all buttons when canAct is false', () => {
    render(<ActionBar {...defaultProps} canAct={false} />);
    const buttons = screen.getAllByRole('button');
    buttons.forEach((button) => {
      expect(button).toBeDisabled();
    });
  });

  it('should display info text when provided', () => {
    render(<ActionBar {...defaultProps} infoText="Select a hex to move" />);
    expect(screen.getByText('Select a hex to move')).toBeInTheDocument();
  });

  it('should have toolbar role for accessibility', () => {
    render(<ActionBar {...defaultProps} />);
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
  });

  it('preserves Enter on a focused map button while keeping the map shortcut available', () => {
    const onAction = jest.fn();
    render(
      <>
        <button type="button">Use 2D map</button>
        <ActionBar
          phase={GamePhase.Movement}
          canUndo={false}
          canAct
          onAction={onAction}
        />
      </>,
    );
    const button = screen.getByRole('button', { name: 'Use 2D map' });
    button.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    fireEvent(button, event);
    expect(event.defaultPrevented).toBe(false);
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onAction).toHaveBeenCalledWith('lock');
  });

  describe('inline Enter ownership', () => {
    function renderWith(extra: React.ReactNode) {
      const onAction = jest.fn();
      render(
        <>
          {extra}
          <ActionBar {...defaultProps} onAction={onAction} />
        </>,
      );
      return onAction;
    }

    function pressEnterOn(target: Element, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...init,
      });
      fireEvent(target, event);
      return event;
    }

    it.each([
      ['summary', <summary key="s" tabIndex={0} data-testid="owner" />],
      [
        'radio',
        <div
          key="r"
          role="radio"
          aria-checked
          tabIndex={0}
          data-testid="owner"
        />,
      ],
      ['tab', <div key="t" role="tab" tabIndex={0} data-testid="owner" />],
      [
        'menu item radio inside a menu',
        <div key="m" role="menu">
          <div
            role="menuitemradio"
            aria-checked
            tabIndex={0}
            data-testid="owner"
          />
        </div>,
      ],
    ])('leaves Enter to a focused %s', (_name, control) => {
      const onAction = renderWith(control);
      const owner = screen.getByTestId('owner');
      const event = pressEnterOn(owner);
      expect(event.defaultPrevented).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
    });

    it('ignores auto-repeat from a held Enter', () => {
      const onAction = renderWith(null);
      pressEnterOn(document.body, { repeat: true });
      expect(onAction).not.toHaveBeenCalled();
    });

    it.each([
      ['modal dialog', <div key="d" role="dialog" aria-modal="true" />],
      [
        'shortcuts help',
        <div
          key="h"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hotkey-help-title"
        />,
      ],
      [
        'non-modal record sheet drawer',
        <div key="n" role="dialog" aria-label="Unit record sheet" />,
      ],
    ])('does not commit while a %s is open', (_name, overlay) => {
      const onAction = renderWith(overlay);
      const event = pressEnterOn(document.body);
      expect(event.defaultPrevented).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
    });

    it('still commits Enter from the focused map board', () => {
      const onAction = renderWith(<svg tabIndex={0} data-testid="board" />);
      pressEnterOn(screen.getByTestId('board'));
      expect(onAction).toHaveBeenCalledWith('lock');
    });
  });
});
