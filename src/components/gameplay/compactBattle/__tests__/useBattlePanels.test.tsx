import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';

import { TeamList } from '../TeamList';
import { useBattlePanels } from '../useBattlePanels';

function view(active: string, turn = 2): IGameplayLayoutViewProps {
  return {
    session: {
      id: 's1',
      config: {},
      units: [
        { id: 'a1', name: 'Atlas AS7-D' },
        { id: 'a2', name: 'Marauder MAD-3R' },
      ],
      currentState: {
        turn,
        phase: GamePhase.WeaponAttack,
        units: { a1: { side: 'player' }, a2: { side: 'player' } },
      },
    },
    controls: {
      view3d: { active: false },
      helpOpen: false,
      handleToggleHelp: jest.fn(),
    },
    phaseQueueProjection: {
      phase: GamePhase.WeaponAttack,
      activeUnitId: active,
      activeSide: 'player',
      unresolvedUnits: [active],
    },
    playerSide: 'player',
    selectedUnitId: active,
    tokens: [
      { unitId: 'a1', side: 'player' },
      { unitId: 'a2', side: 'player' },
    ],
    isPlayerTurn: false,
    onUnitSelect: jest.fn(),
  } as unknown as IGameplayLayoutViewProps;
}

function Harness({ v }: { v: IGameplayLayoutViewProps }) {
  const p = useBattlePanels(v, false);
  return (
    <>
      <button onClick={(e) => p.show('unit', e.currentTarget)}>Unit</button>
      <button onClick={(e) => p.show('team', e.currentTarget)}>Team</button>
      <button>Elsewhere</button>
      <section
        data-testid="panel"
        hidden={!p.surface.panel}
        data-battle-panel={p.surface.panel ?? undefined}
      >
        <button ref={p.closeButton} onClick={p.dismiss}>
          Close
        </button>
        <span data-testid="selected">{p.selected}</span>
        {p.surface.panel === 'team' && (
          <TeamList
            view={v}
            allies={p.allies}
            focusedId={p.surface.focusedId}
            onFocus={p.surface.focusUnit}
          />
        )}
      </section>
      <div data-testid="outside" onClick={p.dismiss} />
      <span data-testid="focused">{p.surface.focusedId}</span>
      <span data-testid="active">{p.surface.activeId}</span>
    </>
  );
}

beforeEach(() => {
  jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
});
afterEach(() => jest.restoreAllMocks());

const panel = () => screen.getByTestId('panel');

function openUnitSheet() {
  const utils = render(<Harness v={view('a1')} />);
  fireEvent.click(screen.getByText('Unit'));
  expect(panel()).toHaveAttribute('data-battle-panel', 'unit');
  expect(screen.getByTestId('selected')).toHaveTextContent('a1');
  return utils;
}

describe('useBattlePanels activation changes', () => {
  it('dismisses a stale unit sheet and returns focus held in the panel to its opener', () => {
    const { rerender } = openUnitSheet();
    expect(screen.getByText('Close')).toHaveFocus();
    act(() => rerender(<Harness v={view('a2')} />));
    expect(panel()).not.toHaveAttribute('data-battle-panel');
    expect(screen.getByTestId('selected')).toHaveTextContent('a2');
    expect(screen.getByText('Unit')).toHaveFocus();
  });

  it('dismisses the sheet on a new turn for the same actor', () => {
    const { rerender } = openUnitSheet();
    act(() => rerender(<Harness v={view('a1', 3)} />));
    expect(panel()).not.toHaveAttribute('data-battle-panel');
  });

  it('keeps focus the player already moved outside the panel', () => {
    const { rerender } = openUnitSheet();
    screen.getByText('Elsewhere').focus();
    act(() => rerender(<Harness v={view('a2')} />));
    expect(panel()).not.toHaveAttribute('data-battle-panel');
    expect(screen.getByText('Elsewhere')).toHaveFocus();
  });

  it('keeps the unit sheet across re-renders of the same activation', () => {
    const { rerender } = openUnitSheet();
    act(() => rerender(<Harness v={view('a1')} />));
    expect(panel()).toHaveAttribute('data-battle-panel', 'unit');
  });

  it('leaves the team panel open across an activation change', () => {
    const { rerender } = render(<Harness v={view('a1')} />);
    fireEvent.click(screen.getByText('Team'));
    act(() => rerender(<Harness v={view('a2')} />));
    expect(panel()).toHaveAttribute('data-battle-panel', 'team');
  });
});

// Focus returns one frame after the panel closes.
describe('useBattlePanels focus after closing', () => {
  let frames: FrameRequestCallback[];
  const nextFrame = () => act(() => frames.splice(0).forEach((run) => run(0)));
  beforeEach(() => {
    frames = [];
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((run) => frames.push(run));
  });

  it('leaves the focus where the player moved it before that frame', () => {
    openUnitSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    screen.getByText('Elsewhere').focus();
    nextFrame();
    expect(screen.getByText('Elsewhere')).toHaveFocus();
  });

  it('leaves the focus in a panel opened before that frame', () => {
    openUnitSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    screen.getByText('Team').focus();
    fireEvent.click(screen.getByText('Team'));
    nextFrame();
    expect(panel()).toContainElement(document.activeElement as HTMLElement);
  });

  it.each<[string, (user: ReturnType<typeof userEvent.setup>) => unknown]>([
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['the close button', (user) => user.click(screen.getByText('Close'))],
    ['a tap outside', (user) => user.click(screen.getByTestId('outside'))],
  ])('returns it to the button after %s', async (_, close) => {
    openUnitSheet();
    await close(userEvent.setup());
    expect(panel()).not.toHaveAttribute('data-battle-panel');
    nextFrame();
    expect(screen.getByText('Unit')).toHaveFocus();
  });

  it('returns it when the focused element goes with the panel', () => {
    render(<Harness v={view('a1')} />);
    fireEvent.click(screen.getByText('Team'));
    const ally = screen.getByRole('button', { name: /^Focus on Marauder/ });
    ally.focus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(ally).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
    nextFrame();
    expect(screen.getByText('Team')).toHaveFocus();
  });
});

describe('useBattlePanels team selection', () => {
  it('focuses a keyboard-chosen ally, closes the list and returns focus without changing the order', async () => {
    const user = userEvent.setup();
    const v = view('a1');
    render(<Harness v={v} />);
    const trigger = screen.getByText('Team');

    trigger.focus();
    await user.keyboard('{Enter}');
    expect(panel()).toHaveAttribute('data-battle-panel', 'team');
    expect(screen.getByText('Close')).toHaveFocus();

    await user.tab();
    expect(
      screen.getByRole('button', { name: /^Focus on Atlas AS7-D/ }),
    ).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const ally = screen.getByRole('button', {
      name: /^Focus on Marauder MAD-3R/,
    });
    expect(ally).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(panel()).not.toHaveAttribute('data-battle-panel');
    expect(screen.queryByRole('list')).toBeNull();
    expect(trigger).toHaveFocus();
    expect(screen.getByTestId('focused')).toHaveTextContent('a2');
    expect(screen.getByTestId('active')).toHaveTextContent('a1');
    expect(screen.getByTestId('selected')).toHaveTextContent('a1');
    expect(v.onUnitSelect).not.toHaveBeenCalled();
  });
});
