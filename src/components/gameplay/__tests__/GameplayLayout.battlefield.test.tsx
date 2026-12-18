/** @spec openspec/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { LockState } from '@/types/gameplay';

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

  it('keeps a single set of layer buttons and an icon for the filtered log on the map', () => {
    renderLayout();
    const board = within(screen.getByTestId('map-panel'));
    expect(board.queryByTestId('left-tray-toggle')).toBeNull();
    const cover = board.getByTestId('overlay-toggle-cover');
    fireEvent.click(cover);
    const pressed = cover.getAttribute('aria-pressed');
    const log = board.getByTestId('event-log-toggle');
    expect(log).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(log);
    expect(log).toHaveAttribute('aria-expanded', 'true');
    expect(board.getByTestId('event-log-search')).toHaveFocus();
    fireEvent.keyDown(board.getByTestId('event-log-content'), {
      key: 'Escape',
    });
    expect(log).toHaveFocus();
    expect(board.queryByTestId('event-log-content')).not.toBeInTheDocument();
    expect(cover).toHaveAttribute('aria-pressed', pressed);
  });

  it('uses exactly one phase control and keeps Enter on the same confirmation path', () => {
    const onAction = jest.fn();
    const session = createDemoSession();
    const units = Object.fromEntries(
      Object.entries(session.currentState.units).map(([id, unit]) => [
        id,
        { ...unit, lockState: LockState.Locked },
      ]),
    );
    render(
      <GameplayLayout
        session={{
          ...session,
          currentState: { ...session.currentState, units },
        }}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
        onAction={onAction}
      />,
    );
    expect(screen.getAllByRole('button', { name: /^End Phase/i })).toHaveLength(
      1,
    );
    expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
    fireEvent.keyDown(screen.getByTestId('event-log-toggle'), { key: 'Enter' });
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
