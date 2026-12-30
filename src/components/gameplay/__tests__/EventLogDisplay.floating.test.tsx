/**
 * The floating (desktop battlefield) event log: an icon-only trigger that
 * opens a tall, searchable reading drawer and gets out of the way after.
 * The inline log (floating=false) is covered by the other EventLogDisplay
 * suites and is unchanged.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import {
  BattleSurface,
  type IBattleSurface,
} from '@/components/gameplay/compactBattle/BattleSurface';
import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import {
  Facing,
  GameSide,
  MovementType,
  type IGameEvent,
} from '@/types/gameplay';
import {
  createGameStartedEvent,
  createInitiativeOrderSetEvent,
  createMovementDeclaredEvent,
} from '@/utils/gameplay/gameEvents';

import { BattleViewer } from '../battleSidesContext';
import {
  ACTORS,
  makeLog,
  renderFloating,
  scrollLog,
} from './EventLogDisplay.windowing.test-helpers';

function Controlled({ count }: { count: number }): React.ReactElement {
  const [collapsed, setCollapsed] = useState(true);
  return (
    <EventLogDisplay
      events={makeLog(count)}
      actorLookup={ACTORS}
      floating
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
    />
  );
}

const trigger = () => screen.getByRole('button', { name: 'Event log' });
const search = () =>
  screen.getByRole('searchbox', { name: 'Search Event Log' });

describe('showing a row on the map', () => {
  it('centers on the unit of the row and closes the drawer over the map', () => {
    const onRowFocus = jest.fn();
    renderFloating(12, { onRowFocus });
    fireEvent.click(trigger());
    fireEvent.click(screen.getAllByTitle(/Show on the Map$/)[0]);
    expect(onRowFocus).toHaveBeenCalledTimes(1);
    expect(Object.keys(ACTORS)).toContain(onRowFocus.mock.calls[0][1]);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers no button for a unit the map cannot show, and arrow keys pass it', () => {
    const onRowFocus = jest.fn();
    renderFloating(60, { onRowFocus, locatedUnitIds: new Set(['locust']) });
    fireEvent.click(trigger());
    const rows = screen.getAllByTestId('event-row');
    const plain = rows.findIndex((row) => row.tagName === 'DIV');
    expect(plain).toBeGreaterThanOrEqual(0);
    fireEvent.click(rows[plain]);
    fireEvent.keyDown(rows[plain], { key: 'Enter' });
    expect(onRowFocus).not.toHaveBeenCalled();
    act(() => rows[plain].focus());
    fireEvent.keyDown(rows[plain], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getAllByTestId('event-row')[plain + 1],
    );
  });
});

function visibleText(row: HTMLElement) {
  const copy = row.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  return copy.textContent?.replace(/\s+/g, ' ').trim();
}

describe('EventLogDisplay floating drawer', () => {
  it('uses battle focus for the drawer actions and search controls', () => {
    renderFloating(2000);
    fireEvent.click(trigger());
    scrollLog(28 * 500);
    const close = screen.getByTestId('event-log-close');
    const latest = screen.getByTestId('event-log-jump-latest');
    const controls = [
      close,
      latest,
      search(),
      screen.getByTestId('event-log-search-prev'),
      screen.getByTestId('event-log-search-next'),
    ];
    expect(
      controls
        .filter((control) => control.className.includes('ring-accent'))
        .map((control) => control.dataset.testid),
    ).toEqual([]);
    expect(screen.getByRole('dialog')).toHaveClass('window');
    expect(close).toHaveAttribute('title', 'Close event log (Esc)');
  });

  it('keeps the phone history readable before search and preserves the active result across visits', () => {
    render(
      <BattleSurface.Provider
        value={{ historyOpen: 'corner' } as IBattleSurface}
      >
        <Controlled count={120} />
      </BattleSurface.Provider>,
    );
    fireEvent.click(trigger());
    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveAttribute('data-phone-log');
    expect(screen.getByTestId('event-log-close')).toHaveFocus();
    expect(screen.queryByRole('searchbox')).toBeNull();
    const list = screen.getByRole('list');
    expect(list).toBeVisible();
    expect(drawer.querySelector('[data-wheel-rim]')).toBeInTheDocument();
    const expand = screen.getByRole('button', { name: 'Search event log' });
    expect(expand).toHaveTextContent(/^$/);
    fireEvent.click(expand);
    expect(search()).toHaveFocus();
    expect(screen.getByRole('list')).toBe(list);
    fireEvent.change(search(), { target: { value: 'HBK' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(screen.getByTestId('event-log-search-count')).toHaveTextContent(
      /^2 of /,
    );
    fireEvent.click(screen.getByTestId('event-log-close'));
    fireEvent.click(trigger());
    expect(screen.getByTestId('event-log-close')).toHaveFocus();
    expect(search()).toHaveValue('HBK');
    expect(screen.getByTestId('event-log-search-count')).toHaveTextContent(
      /^2 of /,
    );
    fireEvent.keyDown(screen.getByTestId('event-log-close'), { key: 'Escape' });
    expect(search()).toHaveValue('');
    expect(search()).toHaveFocus();
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(trigger()).toHaveFocus();
  });

  it('shows an icon-only trigger whose count lives only in its title', () => {
    renderFloating(12);
    const button = trigger();
    expect(button).toBe(screen.getByTestId('event-log-toggle'));
    expect(button).toHaveAttribute(
      'title',
      'Search battle history (12 events so far)',
    );
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button.textContent).toBe('');
    expect(screen.queryByTestId('event-log-count')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a labelled drawer, focuses search, and shows the heading count', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    const drawer = screen.getByRole('dialog', { name: 'Event Log' });
    expect(drawer).toHaveAttribute('open');
    expect(drawer).toHaveAttribute('data-testid', 'event-log-drawer');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(search()).toHaveFocus();
    expect(screen.getByTestId('event-log-count')).toHaveTextContent(
      'Event Log (12)',
    );
    expect(drawer).toHaveAccessibleDescription('Event Log (12) Newest first');
    expect(drawer).toContainElement(screen.getByTestId('event-log-content'));
    expect(drawer).toContainElement(screen.getByTestId('event-log-list'));
    expect(screen.getByTestId('event-log-content')).not.toHaveStyle({
      maxHeight: '240px',
    });
  });

  it('leaves the search alone on touch, where the keyboard would cover the log', () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      renderFloating(12);
      fireEvent.click(trigger());
      expect(search()).not.toHaveFocus();
      expect(screen.getByTestId('event-log-close')).toHaveFocus();
    } finally {
      window.matchMedia = real;
    }
  });

  it('labels movement and both initiative rolls without guessing a winner or a first mover', () => {
    const [roll, move] = makeLog(2);
    renderFloating(0, {
      events: [
        {
          ...roll,
          payload: {
            playerRoll: 9,
            opponentRoll: 4,
            playerModifier: 1,
            playerTotal: 10,
            winner: GameSide.Opponent,
            movesFirst: GameSide.Player,
          },
        },
        move,
      ],
    });
    fireEvent.click(trigger());
    const entries = screen.getAllByTestId('event-row');
    // The opposing modifier is private. Only the recorded winner is known,
    // and the player who won has yet to choose the acting order.
    expect(entries[1]).toHaveAttribute(
      'title',
      expect.stringContaining('Opponent wins'),
    );
    expect(entries[1]).not.toHaveTextContent(/wins|first/);
    expect(entries.map(visibleText)).toEqual([
      'ATL-7K spent 2 movement points',
      'Initiative Player 9 + 1 = 10 vs Opponent 4',
    ]);
  });

  it('labels the same rolls, winner and first mover for each seated viewer', () => {
    const [roll] = makeLog(1);
    const order = createInitiativeOrderSetEvent(
      roll.gameId,
      2,
      1,
      GameSide.Opponent,
      GameSide.Player,
    );
    const events: IGameEvent[] = [
      { ...roll, payload: { ...roll.payload, winner: GameSide.Opponent } },
      order,
    ];
    const drawer = (viewer: GameSide) => (
      <BattleViewer.Provider value={viewer}>
        <EventLogDisplay events={events} floating />
      </BattleViewer.Provider>
    );
    const { rerender } = render(drawer(GameSide.Player));
    const row = screen.getByTestId('event-row');
    expect(visibleText(row)).toBe(
      'Initiative Your side 9 vs Enemy 4 Enemy wins · Your side goes first',
    );
    rerender(drawer(GameSide.Opponent));
    expect(visibleText(row)).toBe(
      'Initiative Enemy 9 vs Your side 4 Your side wins · Enemy goes first',
    );
    expect(row).toHaveAttribute(
      'title',
      expect.stringContaining('Enemy 9 vs Your side 4. Your side wins'),
    );
    expect(screen.getByTitle('Your side wins')).toHaveClass(
      'text-tactical-allied',
    );
    expect(screen.getByTitle('Enemy goes first')).toHaveClass(
      'text-tactical-opposing',
    );
    fireEvent.change(search(), { target: { value: 'your side 4' } });
    expect(screen.getByTestId('event-log-search-count')).toHaveTextContent(
      '1 of 1',
    );
  });

  it('shows a held position beside the checked hex and keeps the full movement sentence searchable', () => {
    const hold = createMovementDeclaredEvent({
      gameId: 'evwin',
      sequence: 1,
      turn: 1,
      unitId: 'atlas',
      from: { q: 0, r: 0 },
      to: { q: 0, r: 0 },
      facing: Facing.Northeast,
      movementType: MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
    });
    renderFloating(0, { events: [hold] });
    fireEvent.click(trigger());
    const row = screen.getByTestId('event-row');
    expect(
      row.querySelector('[data-icon-name="hold-position"]'),
    ).toBeInTheDocument();
    expect(visibleText(row)).toBe('ATL-7K held position');
    expect(row).toHaveAttribute('title', 'ATL-7K Stood still (0 MP)');
    for (const value of ['stood still', 'held position']) {
      fireEvent.change(search(), { target: { value } });
      expect(screen.getByTestId('event-log-search-count')).toHaveTextContent(
        '1 of 1',
      );
    }
    expect(visibleText(row)).toBe('ATL-7K held position');
  });

  it('names the recorded winner and first mover beside their icons, even when visible dice suggest otherwise', () => {
    const [roll] = makeLog(1);
    const order = createInitiativeOrderSetEvent(
      roll.gameId,
      2,
      1,
      GameSide.Opponent,
      GameSide.Player,
    );
    renderFloating(0, {
      events: [
        { ...roll, payload: { ...roll.payload, winner: GameSide.Opponent } },
        order,
      ],
    });
    fireEvent.click(trigger());
    const row = screen.getByTestId('event-row');
    expect(visibleText(row)).toBe(
      'Initiative Player 9 vs Opponent 4 Opponent wins · Player goes first',
    );
    expect(row).toHaveAttribute('data-initiative-order');
    for (const [icon, caption] of [
      ['first', 'Player goes first'],
      ['trophy', 'Opponent wins'],
    ]) {
      const group = screen.getByText(caption).parentElement;
      expect(group).toHaveClass('inline-flex', 'whitespace-nowrap');
      expect(group).toContainElement(
        row.querySelector(`[data-icon-name="${icon}"]`),
      );
    }
    fireEvent.change(search(), { target: { value: 'goes first' } });
    expect(screen.getByTestId('event-log-search-count')).toHaveTextContent(
      '1 of 1',
    );
    expect(visibleText(row)).toContain('Player goes first');
  });

  it('distinguishes grouped entries from the source event count', () => {
    const events = [
      createGameStartedEvent('evwin', 0, GameSide.Player),
      ...makeLog(120),
    ];
    renderFloating(0, { events });
    fireEvent.click(trigger());
    // Only part of the history is mounted. GameStarted folds into the log.
    expect(screen.getAllByRole('listitem').length).toBeLessThan(120);
    expect(screen.getByTestId('event-log-count').textContent).toBe(
      'Event Log (121)',
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Event Log (121) Grouped into 120 entries · newest first',
    );
  });

  it('marks every visible match in context and removes the marks when cleared', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    const list = screen.getByTestId('event-log-list');
    const before = list.textContent;
    const marked = () =>
      [...list.querySelectorAll('mark')].map((m) => m.textContent);
    fireEvent.change(search(), { target: { value: '  WaLked  ' } });
    expect(marked()).toEqual(['Walked', 'Walked']);
    expect(list.querySelectorAll('[aria-current=true]')).toHaveLength(1);
    expect(list.textContent).toBe(before);
    fireEvent.change(search(), { target: { value: 'body.*' } });
    expect(marked()).toEqual([]);
    fireEvent.change(search(), { target: { value: 'HBK' } });
    expect(marked().length).toBeGreaterThan(1);
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(marked()).toEqual([]);
    expect(list.textContent).toBe(before);
  });

  it('leaves Enter and Escape with the input method during composition', () => {
    renderFloating(100);
    fireEvent.click(trigger());
    fireEvent.change(search(), { target: { value: 'HBK' } });
    const count = screen.getByTestId('event-log-search-count');
    expect(count).toHaveTextContent(/^1 of /);
    fireEvent.keyDown(search(), { key: 'Enter', isComposing: true });
    expect(count).toHaveTextContent(/^1 of /);
    fireEvent.keyDown(search(), { key: 'Escape', isComposing: true });
    expect(search()).toHaveValue('HBK');
    fireEvent.change(search(), { target: { value: '' } });
    fireEvent.keyDown(search(), { key: 'Escape', isComposing: true });
    expect(search()).toHaveFocus();
  });

  it('spends Escape on the query first, then closes and restores focus', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    fireEvent.change(search(), { target: { value: 'HBK' } });
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(search()).toHaveValue('');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it.each(['event-log-search-next', 'event-log-list'])(
    'clears a query before closing when focus is on %s',
    (testId) => {
      renderFloating(24);
      fireEvent.click(trigger());
      fireEvent.change(search(), { target: { value: 'HBK' } });
      const control = screen.getByTestId(testId);
      control.focus();
      fireEvent.keyDown(control, { key: 'Escape' });
      expect(search()).toHaveFocus();
      expect(search()).toHaveValue('');
      fireEvent.keyDown(search(), { key: 'Escape' });
      expect(trigger()).toHaveFocus();
    },
  );

  it('closes from the close button and restores trigger focus', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('button', { name: 'Close event log' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('closes on a click away from the drawer (its backdrop)', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    const drawer = screen.getByRole('dialog');
    drawer.getBoundingClientRect = () =>
      ({ left: 500, right: 980, top: 0, bottom: 800 }) as DOMRect;
    fireEvent.click(drawer, { clientX: 520, clientY: 40 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(drawer, { clientX: 100, clientY: 40 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('closes on the native cancel request (Escape / back gesture)', () => {
    renderFloating(12);
    fireEvent.click(trigger());
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('drives a controlled parent through onCollapsedChange', () => {
    render(<Controlled count={5} />);
    fireEvent.click(trigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close event log' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps search and windowing for long logs inside the drawer', () => {
    renderFloating(2000);
    fireEvent.click(trigger());
    const items = screen.getAllByRole('listitem');
    expect(items.length).toBeLessThan(2000);
    expect(items[0]).toHaveAttribute('aria-setsize', '2000');
    fireEvent.change(search(), { target: { value: 'HBK-4G' } });
    expect(screen.getByTestId('event-log-search-count').textContent).toMatch(
      /^1 of \d+$/,
    );
  });

  // jsdom 26 has no showModal()/close(). These stand-ins behave like a
  // browser: close() drops `open` at once and fires `close` in a later task,
  // so a close that React did not start arrives after the fact.
  describe('with browser-like native dialog close', () => {
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    beforeEach(() => {
      proto.showModal = function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      };
      proto.close = function (this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        setTimeout(() => this.dispatchEvent(new Event('close')), 0);
      };
    });
    afterEach(() => {
      delete proto.showModal;
      delete proto.close;
    });
    const flushTasks = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

    it('resyncs the trigger after a native close, returns focus and reopens', async () => {
      renderFloating(12);
      fireEvent.click(trigger());
      const drawer = screen.getByRole('dialog');
      expect(search()).toHaveFocus();
      // e.g. a form[method=dialog] submit or closedby="any" light dismiss.
      act(() => (drawer as HTMLDialogElement).close());
      await flushTasks();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(trigger()).toHaveAttribute('aria-expanded', 'false');
      expect(trigger()).toHaveFocus();
      fireEvent.click(trigger());
      const reopened = screen.getByRole('dialog');
      expect(reopened).toHaveAttribute('open');
      expect(trigger()).toHaveAttribute('aria-expanded', 'true');
      expect(search()).toHaveFocus();
    });

    it('ignores the close queued by StrictMode effect cleanup', async () => {
      render(
        <React.StrictMode>
          <Controlled count={12} />
        </React.StrictMode>,
      );
      fireEvent.click(trigger());
      await flushTasks();
      const drawer = screen.getByRole('dialog');
      expect(drawer).toHaveAttribute('open');
      expect(trigger()).toHaveAttribute('aria-expanded', 'true');
      // The spec's Escape order still holds once the stale close has fired.
      fireEvent.change(search(), { target: { value: 'HBK' } });
      fireEvent.keyDown(search(), { key: 'Escape' });
      expect(search()).toHaveValue('');
      expect(screen.getByRole('dialog')).toHaveAttribute('open');
      fireEvent.keyDown(search(), { key: 'Escape' });
      await flushTasks();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(trigger()).toHaveFocus();
      fireEvent.click(trigger());
      await flushTasks();
      expect(screen.getByRole('dialog')).toHaveAttribute('open');
      expect(search()).toHaveFocus();
    });
  });

  it('leaves the inline log unchanged', () => {
    render(
      <EventLogDisplay
        events={makeLog(3)}
        actorLookup={ACTORS}
        maxHeight={150}
      />,
    );
    expect(screen.getByTestId('event-log-count')).toHaveTextContent(
      'Event Log (3)',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('event-log-content')).toHaveStyle({
      maxHeight: '150px',
    });
  });
});
