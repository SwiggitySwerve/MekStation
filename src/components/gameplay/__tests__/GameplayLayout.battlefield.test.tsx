/** @spec openspec/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  createDemoSession,
  GameplayLayout,
  renderLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

describe('Tactical battlefield layout', () => {
  it('gives the full field to an unselected board and restores the split on selection', () => {
    const { session, rerender } = renderLayout();
    expect(screen.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-projection-mode',
      'tabletop',
    );
    expect(screen.getByTestId('tabletop-labels')).toBeInTheDocument();
    expect(screen.getByTestId('overlay-toggle-elevation')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    fireEvent.click(screen.getByTestId('overlay-toggle-elevation'));
    expect(screen.getByTestId('overlay-toggle-elevation')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const map = screen.getByTestId('map-panel');
    expect(map).toHaveAttribute('data-map-panel-width', '100');
    expect(screen.queryByTestId('resize-handle')).not.toBeInTheDocument();
    expect(screen.getByTestId('record-sheet-panel')).toHaveClass('absolute');
    expect(screen.getByTestId('no-unit-selected')).toHaveTextContent(
      'Select a unit to view its status',
    );

    rerender(
      <GameplayLayout
        session={session}
        selectedUnitId="unit-player-1"
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByTestId('map-panel')).toBe(map);
    expect(screen.getByTestId('overlay-toggle-elevation')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(map).not.toHaveAttribute('data-map-panel-width', '100');
    expect(screen.getByTestId('record-sheet-panel')).not.toHaveClass(
      'absolute',
    );
    expect(screen.getByTestId('resize-handle')).toBeInTheDocument();
    expect(screen.getByTestId('record-sheet-unit-name')).toHaveTextContent(
      'Atlas',
    );
  });

  it('keeps lenses and the filtered log inside the map without consuming a row', () => {
    renderLayout();
    const board = within(screen.getByTestId('map-panel'));
    const lenses = board.getByRole('button', { name: 'Show map lenses' });
    const log = board.getByTestId('event-log-toggle');
    expect(log).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(lenses);
    expect(lenses).toHaveAttribute('aria-expanded', 'true');
    expect(board.getByTestId('tactical-lens-controls')).toBeVisible();
    fireEvent.click(log);
    expect(log).toHaveAttribute('aria-expanded', 'true');
    expect(lenses).toHaveAttribute('aria-expanded', 'false');
    expect(board.getByTestId('event-log-content')).toBeVisible();
    fireEvent.keyDown(board.getByTestId('event-log-content'), {
      key: 'Escape',
    });
    expect(log).toHaveFocus();
    expect(board.queryByTestId('event-log-content')).not.toBeInTheDocument();
    fireEvent.click(lenses);
    fireEvent.keyDown(board.getByTestId('tactical-lens-controls'), {
      key: 'Escape',
    });
    expect(lenses).toHaveFocus();
    expect(lenses).toHaveAttribute('aria-expanded', 'false');
  });

  it('uses exactly one phase control and keeps Enter on the same confirmation path', () => {
    const onAction = jest.fn();
    render(
      <GameplayLayout
        session={createDemoSession()}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
        onAction={onAction}
      />,
    );
    expect(screen.getAllByRole('button', { name: /^End Phase/i })).toHaveLength(
      1,
    );
    fireEvent.keyDown(screen.getByTestId('left-tray-toggle'), { key: 'Enter' });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'End Phase?' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm End Phase' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('keeps a refused host command out of the phase button as well as the dock', () => {
    const onAction = jest.fn();
    const reason = 'Waiting for the host to return.';
    render(
      <GameplayLayout
        session={createDemoSession()}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
        onAction={onAction}
        commandGate={{ available: false, reason }}
      />,
    );
    const advance = screen.getByTestId('sp-advance-phase-button');
    expect(advance).toBeDisabled();
    expect(advance).toHaveAccessibleDescription(
      expect.stringContaining(reason),
    );
    fireEvent.click(advance);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
