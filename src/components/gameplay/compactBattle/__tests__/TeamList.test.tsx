/**
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 *   "Camera focus is independent of orders"
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';

import { TeamList } from '../TeamList';

type TeamView = React.ComponentProps<typeof TeamList>['view'];

const UNITS = [
  { id: 'a1', name: 'Atlas AS7-D', side: 'player' },
  { id: 'a2', name: 'Atlas AS7-D', side: 'player' },
  { id: 'm1', name: 'Marauder MAD-3R', side: 'player' },
  { id: 'w1', name: 'Wasp WSP-1A', side: 'player' },
  { id: 'x1', name: 'Hidden Raven', side: 'opponent' },
];

function view(
  activeUnitId: string | null = 'a2',
  unresolvedUnits: readonly string[] = ['a2', 'm1'],
): TeamView {
  return {
    session: {
      units: UNITS,
      currentState: {
        units: Object.fromEntries(UNITS.map(({ id, side }) => [id, { side }])),
      },
    },
    phaseQueueProjection: {
      phase: GamePhase.Movement,
      activeUnitId,
      unresolvedUnits,
    },
  } as unknown as TeamView;
}

const ALLIES = new Set(['a1', 'a2', 'm1', 'w1']);

function renderList(focusedId: string | null = null, onFocus = jest.fn()) {
  render(
    <TeamList
      view={view()}
      allies={ALLIES}
      focusedId={focusedId}
      onFocus={onFocus}
    />,
  );
  return { onFocus, buttons: screen.getAllByRole('button') };
}

describe('TeamList', () => {
  it('lists only allies, keeps ids and distinguishes duplicate chassis', () => {
    const { buttons } = renderList();
    expect(buttons.map((b) => b.getAttribute('data-unit-id'))).toEqual([
      'a1',
      'a2',
      'm1',
      'w1',
    ]);
    expect(screen.queryByText(/Raven/)).toBeNull();
    expect(buttons[0]).toHaveAccessibleName(
      'Focus on Atlas AS7-D · Atlas 1, Moved',
    );
    expect(buttons[1]).toHaveAccessibleName(
      'Focus on Atlas AS7-D · Atlas 2, Active',
    );
  });

  it('shows active, acted and pending state as visible text', () => {
    const { buttons } = renderList();
    expect(within(buttons[0]).getByText('Moved')).toBeVisible();
    expect(within(buttons[1]).getByText('Active')).toBeVisible();
    expect(within(buttons[2]).getByText('Pending')).toBeVisible();
    expect(buttons[1]).toHaveAttribute('aria-current', 'true');
    expect(buttons[0]).not.toHaveAttribute('aria-current');
  });

  it('marks camera focus with aria-pressed separately from the actor', () => {
    const { buttons } = renderList('m1');
    expect(buttons[2]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[2]).toHaveAccessibleName(
      'Show battlefield from Marauder MAD-3R, Pending',
    );
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');
    expect(buttons[1]).toHaveAttribute('aria-current', 'true');
  });

  it('keeps one tab stop on the camera-focused ally, else the actor', () => {
    const { buttons } = renderList('w1');
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it('falls back to the acting ally for the tab stop', () => {
    const { buttons } = renderList();
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  it('moves between allies with arrows, Home and End without focusing', () => {
    const { buttons, onFocus } = renderList();
    act(() => buttons[1].focus());
    fireEvent.keyDown(buttons[1], { key: 'ArrowDown' });
    expect(buttons[2]).toHaveFocus();
    expect(buttons[2].tabIndex).toBe(0);
    expect(buttons[1].tabIndex).toBe(-1);
    fireEvent.keyDown(buttons[2], { key: 'End' });
    expect(buttons[3]).toHaveFocus();
    fireEvent.keyDown(buttons[3], { key: 'ArrowDown' });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0], { key: 'ArrowUp' });
    expect(buttons[3]).toHaveFocus();
    fireEvent.keyDown(buttons[3], { key: 'Home' });
    expect(buttons[0]).toHaveFocus();
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('jumps to the next ally whose name starts with a typed letter', () => {
    const { buttons, onFocus } = renderList();
    act(() => buttons[1].focus());
    fireEvent.keyDown(buttons[1], { key: 'w' });
    expect(buttons[3]).toHaveFocus();
    fireEvent.keyDown(buttons[3], { key: 'a' });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0], { key: 'a' });
    expect(buttons[1]).toHaveFocus();
    fireEvent.keyDown(buttons[1], { key: 'a', ctrlKey: true });
    expect(buttons[1]).toHaveFocus();
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('focuses the camera on the chosen ally by tap or Enter', () => {
    const { buttons, onFocus } = renderList();
    fireEvent.click(buttons[2]);
    expect(onFocus).toHaveBeenLastCalledWith('m1');
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('brings the current ally into view when the list opens', () => {
    const scroll = jest.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      const { buttons } = renderList('w1');
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(buttons[3]);
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('reports an empty team', () => {
    render(
      <TeamList
        view={view()}
        allies={new Set()}
        focusedId={null}
        onFocus={jest.fn()}
      />,
    );
    expect(screen.getByText('No allies on the map.')).toBeInTheDocument();
  });
});
