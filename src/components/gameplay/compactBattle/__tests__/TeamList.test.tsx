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
      config: {},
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

  it('marks the unit the computer plays, beside its number', () => {
    const { session, ...rest } = view();
    const units = UNITS.map((unit) =>
      unit.id === 'a2' ? { ...unit, playedBy: 'computer' } : unit,
    );
    render(
      <TeamList
        view={
          { ...rest, session: { ...session, units } } as unknown as TeamView
        }
        allies={ALLIES}
        focusedId={null}
        onFocus={jest.fn()}
      />,
    );
    const [own, ally] = screen.getAllByRole('button');
    expect(own).not.toHaveTextContent('AI');
    expect(ally).toHaveTextContent('Atlas 2 (AI)');
    expect(ally).toHaveAccessibleName(
      'Focus on Atlas AS7-D · Atlas 2, played by the computer, Active',
    );
  });

  it('shows the pilot of a contract battle under the label', () => {
    const { session, ...rest } = view();
    render(
      <TeamList
        view={
          {
            ...rest,
            session: {
              ...session,
              config: { contractId: 'contract-1' },
              units: [
                {
                  id: 'a1',
                  name: 'Atlas AS7-D (Ari Voss)',
                  designName: 'Atlas AS7-D',
                  side: 'player',
                },
                {
                  id: 'w1',
                  name: 'Dire Wolf Prime (Lena Kerensky)',
                  designName: 'Dire Wolf Prime',
                  side: 'player',
                },
              ],
            },
          } as unknown as TeamView
        }
        allies={ALLIES}
        focusedId={null}
        onFocus={jest.fn()}
      />,
    );
    const [atlas, wolf] = screen.getAllByRole('button');
    expect(within(atlas).getByText('Atlas')).toBeInTheDocument();
    expect(within(atlas).getByText('Ari Voss')).toBeInTheDocument();
    expect(within(wolf).getByText('Dire Wolf')).toBeInTheDocument();
    expect(within(wolf).getByText('Lena Kerensky')).toBeInTheDocument();
  });

  it('shows active, acted and pending state as text', () => {
    const { buttons } = renderList();
    expect(within(buttons[0]).getByText('Moved')).toBeInTheDocument();
    expect(within(buttons[1]).getByText('Active')).toBeInTheDocument();
    expect(within(buttons[2]).getByText('Pending')).toBeInTheDocument();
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
