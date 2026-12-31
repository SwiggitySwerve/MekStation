import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { ToastProvider, useToast } from '@/components/shared/Toast';
import { GamePhase, GameStatus } from '@/types/gameplay/GameSessionCoreTypes';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';

import { BattleMessageProvider, BattleMessages } from '../BattleWindow';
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
        data-standing={String(p.surface.standing)}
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
      <button onClick={p.surface.toggleTurning}>Pad</button>
      <span data-testid="pad">{String(p.surface.turning)}</span>
      <span data-testid="phone">{String(p.surface.phone)}</span>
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

/** @spec docs/features/playing-a-battle.md#turn-order */
describe('opening Turn Order during a launch notification', () => {
  function RoundBar({ current }: { current: boolean | null }) {
    const panels = useBattlePanels(view('a1'), false);
    const { showToast } = useToast();
    return (
      <>
        <button
          onClick={() =>
            showToast({
              message: 'Launching',
              variant: 'success',
              duration: 50,
            })
          }
        >
          Launch
        </button>
        <button onClick={(event) => panels.show('roster', event.currentTarget)}>
          Turn Order
        </button>
        <div ref={panels.scrollBody} tabIndex={-1} data-testid="turn-list">
          <BattleMessages expanded={false} />
          <div data-floating-roster hidden={panels.surface.panel !== 'roster'}>
            <button disabled={current === null}>Allied</button>
            <button disabled={current === null} aria-current={current ?? false}>
              Atlas
            </button>
          </div>
        </div>
      </>
    );
  }

  it.each([false, true, null])(
    'keeps focus in Turn Order when the notice expires (current unit %s)',
    (current) => {
      jest.useFakeTimers();
      try {
        render(
          <ToastProvider>
            <BattleMessageProvider>
              <RoundBar current={current} />
            </BattleMessageProvider>
          </ToastProvider>,
        );
        fireEvent.click(screen.getByText('Launch'));
        const dismiss = screen.getByRole('button', {
          name: 'Dismiss notification',
        });
        expect(dismiss).toBeVisible();
        fireEvent.click(screen.getByText('Turn Order'));
        const target =
          current === null
            ? screen.getByTestId('turn-list')
            : screen.getByText(current ? 'Atlas' : 'Allied');
        expect(target).toHaveFocus();
        act(() => jest.advanceTimersByTime(50));
        expect(dismiss).not.toBeInTheDocument();
        expect(target).toHaveFocus();
      } finally {
        jest.useRealTimers();
      }
    },
  );
});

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
    act(() => ally.focus());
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

describe('useBattlePanels speeds that stand on a wide board', () => {
  const moving = (compact: boolean, active = true) =>
    ({
      ...view('a1'),
      compact,
      composerDockContext: { active, unit: { id: 'a1' } },
      session: {
        ...view('a1').session,
        currentState: {
          ...view('a1').session.currentState,
          phase: GamePhase.Movement,
        },
      },
    }) as unknown as IGameplayLayoutViewProps;
  const shown = () => [
    panel().getAttribute('data-battle-panel'),
    panel().getAttribute('data-standing'),
  ];

  it('remain standing beside an open unit panel until the move ends', () => {
    const { rerender } = render(<Harness v={moving(false)} />);
    expect(shown()).toEqual([null, 'true']);
    // Escape has nothing to close.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(shown()).toEqual([null, 'true']);
    fireEvent.click(screen.getByText('Unit'));
    expect(shown()).toEqual(['unit', 'true']);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(shown()).toEqual([null, 'true']);
    // The move is over: nothing stands there.
    rerender(<Harness v={moving(false, false)} />);
    expect(shown()).toEqual([null, 'false']);
  });

  it('are behind their button on a compact board', () => {
    render(<Harness v={moving(true)} />);
    expect(shown()).toEqual([null, 'false']);
  });
});

describe('useBattlePanels on a phone', () => {
  const sized = (phone: boolean, over: object = {}) =>
    ({
      ...view('a1'),
      phoneLayout: phone,
      compact: phone,
      ...over,
    }) as unknown as IGameplayLayoutViewProps;
  const over = view('a1').session;
  const finished = {
    session: {
      ...over,
      currentState: { ...over.currentState, status: GameStatus.Completed },
    },
  };

  it.each([
    ['a battle in play', {}],
    ['a game master', { shellMode: 'gm' }],
    ['a finished battle', finished],
  ])('gives %s the same answer: this is a phone', (_, state) => {
    const { unmount } = render(<Harness v={sized(true, state)} />);
    expect(screen.getByTestId('phone')).toHaveTextContent('true');
    unmount();
    render(<Harness v={sized(false, state)} />);
    expect(screen.getByTestId('phone')).toHaveTextContent('false');
  });

  it.each([
    ['leaves the tools closed on a phone', true, null],
    ['opens the tools at once on a wide screen', false, 'orders'],
  ])('%s when the game master mode starts', (_, phone, open) => {
    const { rerender } = render(<Harness v={sized(phone)} />);
    act(() => rerender(<Harness v={sized(phone, { shellMode: 'gm' })} />));
    expect(panel().getAttribute('data-battle-panel')).toBe(open);
  });

  it('closes what is open when the game master mode ends', () => {
    const { rerender } = render(
      <Harness v={sized(true, { shellMode: 'gm' })} />,
    );
    fireEvent.click(screen.getByText('Team'));
    act(() => rerender(<Harness v={sized(true)} />));
    expect(panel()).not.toHaveAttribute('data-battle-panel');
  });
});

describe('useBattlePanels directional pad', () => {
  const moving = (phone: boolean, answering = false) =>
    ({
      ...view('a1'),
      phoneLayout: phone,
      compact: phone,
      composerDockContext: { active: true, unit: { id: 'a1' } },
      serverBattle: { mode: 'hosted', answering },
    }) as unknown as IGameplayLayoutViewProps;
  const pad = () => screen.getByTestId('pad').textContent;

  it('is open from the start and stays folded once the player folds it', () => {
    const { rerender } = render(<Harness v={moving(false)} />);
    expect(pad()).toBe('true');
    fireEvent.click(screen.getByText('Pad'));
    expect(pad()).toBe('false');
    rerender(<Harness v={{ ...moving(false) }} />);
    expect(pad()).toBe('false');
    fireEvent.click(screen.getByText('Pad'));
    expect(pad()).toBe('true');
  });

  it('is not there for a unit that takes no movement orders', () => {
    render(<Harness v={view('a1')} />);
    expect(pad()).toBe('false');
  });

  it.each([
    ['makes room on a phone', true, 'false'],
    ['stays on a wide screen', false, 'true'],
  ])('%s for a panel and for a question', (_, phone, shown) => {
    const { rerender } = render(<Harness v={moving(phone)} />);
    fireEvent.click(screen.getByText('Unit'));
    expect(pad()).toBe(shown);
    fireEvent.click(screen.getByText('Close'));
    expect(pad()).toBe('true');
    rerender(<Harness v={moving(phone, true)} />);
    expect(pad()).toBe(shown);
    rerender(<Harness v={moving(phone)} />);
    expect(pad()).toBe('true');
  });
});
