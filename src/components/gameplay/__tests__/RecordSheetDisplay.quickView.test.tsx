import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { GameSide } from '@/types/gameplay';

import { BattleViewer } from '../battleSidesContext';
import { BattleSurface } from '../compactBattle/BattleSurface';
import { DESKTOP_SURFACE } from '../HexMapDisplay/__tests__/mapViewport.test-helpers';
import {
  armorList,
  QuickView,
} from './RecordSheetDisplay.quickView.test-helpers';
import { OWN } from './smallUnits.fixtures';

const tab = (name: string) => screen.getByRole('tab', { name });

it('shows the named side of a live record from the guest seat', () => {
  render(
    <BattleViewer.Provider value={GameSide.Opponent}>
      <BattleSurface.Provider
        value={{
          ...DESKTOP_SURFACE,
          sideNames: { player: 'Alpha', opponent: 'Bravo' },
        }}
      >
        <QuickView />
      </BattleSurface.Provider>
    </BattleViewer.Provider>,
  );
  const badge = screen.getByTestId('record-sheet-side-badge');
  expect(badge).toHaveTextContent('Alpha');
  expect(badge.firstChild).toHaveClass('bg-tactical-opposing', 'rotate-45');
});

it('toggles only the active list, starting each reading at the top', () => {
  render(<QuickView />);
  const scroll = screen.getByTestId('scroller');
  scroll.scrollTop = 68;
  fireEvent.click(armorList());
  expect(armorList()).toHaveAttribute('aria-pressed', 'true');
  expect(scroll.scrollTop).toBe(0);
  expect(screen.getByTestId('location-row-head')).toBeVisible();
  expect(document.querySelector('[data-armor-silhouette]')).toBeNull();
  fireEvent.click(tab('Weapons'));
  expect(screen.queryByRole('button', { name: 'Armor List' })).toBeNull();
  const names = screen.getByRole('button', { name: 'Full Names' });
  expect(names).toHaveAttribute('aria-pressed', 'false');
  scroll.scrollTop = 21;
  fireEvent.click(names);
  expect(scroll.scrollTop).toBe(0);
  fireEvent.click(tab('Armor'));
  expect(armorList()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(armorList());
  expect(screen.getByTestId('armor-structure-section')).toHaveAttribute(
    'data-armor-overview',
  );
  fireEvent.click(tab('Weapons'));
  expect(screen.getByRole('button', { name: 'Full Names' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

it('keeps the full identity and distinguishes a destroyed unit from the lost location', () => {
  const state = {
    ...createDemoSession().currentState.units[OWN],
    destroyed: true,
    destroyedLocations: ['right_leg'],
  };
  render(
    <BattleSurface.Provider value={{ ...DESKTOP_SURFACE, finished: true }}>
      <QuickView state={state} />
    </BattleSurface.Provider>,
  );
  const heading = within(screen.getByTestId('heading'));
  const name = heading.getByRole('heading', { name: 'Atlas AS7-D' });
  expect(name.firstChild).toHaveTextContent(/^Atlas$/);
  expect(name).toHaveAttribute('title', 'Atlas AS7-D');
  expect(heading.getByLabelText('Unit destroyed')).toHaveAttribute(
    'data-icon-name',
    'destroyed',
  );
  fireEvent.click(armorList());
  expect(
    within(screen.getByTestId('location-row-right_leg')).getByLabelText(
      'Location destroyed',
    ),
  ).toHaveAttribute('data-icon-name', 'destroyed');
  expect(screen.getByText('Right Leg Lost')).toBeInTheDocument();
});

it('counts whole rows in the current table and keeps the scroll cue on Details', () => {
  render(<QuickView mounts={7} />);
  const scroller = screen.getByTestId('scroller');
  const heading = screen.getByTestId('heading');
  const range = () => heading.querySelector('[data-sheet-progress]');
  Object.defineProperties(scroller, {
    clientHeight: { value: 110 },
    scrollHeight: { value: 240 },
  });
  const place = (node: Element, top: number, height: number) => {
    jest.spyOn(node, 'getBoundingClientRect').mockReturnValue({
      top,
      bottom: top + height,
      height,
    } as DOMRect);
  };
  place(scroller, 0, 110);
  for (const [name, total] of [
    ['Armor', 8],
    ['Weapons', 7],
  ] as const) {
    fireEvent.click(tab(name));
    if (name === 'Armor') fireEvent.click(armorList());
    const [labels, ...rows] = screen.getAllByRole('row');
    expect(rows).toHaveLength(total);
    place(labels, 0, 20);
    rows.forEach((row, i) => {
      place(row, 20 + i * 25, 25);
      // The fourth name alone would fit. Its row and values do not.
      place(within(row).getByRole('rowheader'), 20 + i * 25, 14);
    });
    fireEvent.scroll(scroller);
    expect(range()).toHaveTextContent('1–3 of ' + total + ' ↓');
    expect(rows[2]).not.toHaveAttribute('data-sheet-cut');
    expect(rows[3]).toHaveAttribute('data-sheet-cut');
    rows.forEach((row, i) => place(row, 20 + (i - total + 3) * 25, 25));
    fireEvent.scroll(scroller, { target: { scrollTop: 130 } });
    expect(range()).toHaveTextContent(`${total - 2}–${total} of ${total}`);
    expect(rows[total - 3]).not.toHaveAttribute('data-sheet-cut');
    expect(rows[total - 4].style.clipPath).toBe('inset(25px 0 0)');
  }
  fireEvent.click(tab('Details'));
  expect(range()).toHaveTextContent('↓');
  fireEvent.scroll(scroller, { target: { scrollTop: 130 } });
  expect(range()).toHaveTextContent('↑');
});

it('keeps identity and the three tabs outside the scroller and switches by keyboard', () => {
  render(<QuickView />);
  const header = within(screen.getByTestId('heading'));
  const body = screen.getByTestId('scroller');
  expect(header.getByTestId('record-sheet-unit-name')).toHaveTextContent(
    'Atlas AS7-D',
  );
  expect(header.getByTestId('record-sheet-side-badge')).toHaveTextContent(
    'Player',
  );
  expect(header.getByRole('tablist', { name: 'Unit sections' })).toBeVisible();
  expect(header.getAllByRole('tab').map((t) => t.title)).toEqual([
    'Armor',
    'Weapons',
    'Details',
  ]);
  expect(tab('Weapons').querySelector('svg')).toHaveAttribute(
    'data-icon-name',
    'armament',
  );
  for (const button of header.getAllByRole('tab')) {
    expect(button).toHaveAccessibleName(button.title);
    expect(button).toHaveTextContent(/^$/);
    expect(button.querySelector('svg')).toBeInTheDocument();
  }
  const panel = screen.getByRole('tabpanel', { name: 'Armor' });
  expect(within(panel).getByTestId('location-armor-head')).toBeVisible();
  expect(screen.getByTestId('pilot-status')).not.toBeVisible();
  expect(screen.getByTestId('weapons-section')).not.toBeVisible();
  body.scrollTop = 140;
  tab('Armor').focus();
  fireEvent.keyDown(tab('Armor'), { key: 'ArrowRight' });
  expect(tab('Weapons')).toHaveFocus();
  expect(tab('Weapons')).toHaveAttribute('aria-controls', panel.id);
  expect(body.scrollTop).toBe(0);
  expect(panel).toHaveAccessibleName('Weapons');
  expect(screen.getByTestId('weapons-section')).toBeVisible();
  expect(screen.getByTestId('location-armor-head')).not.toBeVisible();
  fireEvent.keyDown(tab('Weapons'), { key: 'End' });
  expect(tab('Details')).toHaveFocus();
  expect(screen.getByTestId('pilot-status')).toBeVisible();
  expect(screen.getByTestId('movement-info')).toBeVisible();
  expect(screen.getByTestId('weapons-section')).not.toBeVisible();
  fireEvent.keyDown(tab('Details'), { key: 'Home' });
  expect(tab('Armor')).toHaveFocus();
  expect(screen.getByTestId('location-armor-head')).toBeVisible();
});

it('shows the full weapon and location on request without changing the accessible names', () => {
  render(<QuickView />);
  fireEvent.click(tab('Weapons'));
  const names = screen.getByRole('button', { name: 'Full Names' });
  const weapon = screen.getByTestId('weapon-name-pulse');
  const mount = screen.getByTestId('weapon-location-pulse');
  expect(weapon).toHaveTextContent('ER M Pulse Laser');
  expect(weapon).toHaveAttribute('title', 'ER Medium Pulse Laser');
  expect(
    screen.getByRole('rowheader', { name: 'ER Medium Pulse Laser' }),
  ).toBeVisible();
  expect(within(mount).getByText('RA')).toBeVisible();
  expect(mount).toHaveAccessibleName('Right Arm');
  fireEvent.click(names);
  expect(names).toHaveAttribute('aria-pressed', 'true');
  expect(weapon).toHaveTextContent('ER Medium Pulse Laser');
  expect(mount).toHaveTextContent(/^Right Arm$/);
  expect(
    screen.getByRole('rowheader', { name: 'ER Medium Pulse Laser' }),
  ).toBeVisible();
  fireEvent.click(names);
  expect(weapon).toHaveTextContent('ER M Pulse Laser');
  fireEvent.click(tab('Details'));
  expect(screen.queryByRole('button', { name: 'Full Names' })).toBeNull();
});

it('uses the existing trooper status for a platoon and explains its empty weapon list', () => {
  render(<QuickView infantry />);
  expect(tab('Status')).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByTestId('small-unit-count')).toHaveTextContent('22/28');
  expect(screen.queryByRole('tab', { name: 'Armor' })).toBeNull();
  fireEvent.click(tab('Weapons'));
  expect(screen.getByText('No weapons')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Full Names' })).toBeNull();
});

it('keeps the heading beside the round bar only while all five taps fit', () => {
  const original = window.ResizeObserver;
  const resize = new Map<Element, () => void>();
  window.ResizeObserver = class {
    constructor(private notify: ResizeObserverCallback) {}
    observe(target: Element) {
      resize.set(target, () => this.notify([], this));
    }
    unobserve() {}
    disconnect() {}
  };
  try {
    render(
      <div data-battle-root="compact" data-testid="board">
        <div data-battle-window="round" data-testid="round" />
        <QuickView />
      </div>,
    );
    const round = screen.getByTestId('round');
    const board = screen.getByTestId('board');
    const panel = screen.getByTestId('scroller').parentElement!;
    panel.getBoundingClientRect = () => new DOMRect(8, 0, 320, 200);
    round.getBoundingClientRect = () => new DOMRect(304, 0, 256, 44);
    resize.get(board)!();
    expect(panel).toHaveAttribute('data-beside-round');
    expect(panel.style.getPropertyValue('--beside-round')).toBe('292px');
    round.getBoundingClientRect = () => new DOMRect(303.9, 0, 256.1, 44);
    resize.get(round)!();
    expect(panel).not.toHaveAttribute('data-beside-round');
    expect(panel.style.getPropertyValue('--beside-round')).toBe('291px');
  } finally {
    window.ResizeObserver = original;
  }
});

it('marks the tabbed reading window only while no unit order shares it', () => {
  const { rerender } = render(<QuickView />);
  const win = screen.getByTestId('scroller').parentElement!;
  expect(win).toHaveAttribute('data-unit-record', 'read-only');
  fireEvent.click(tab('Details'));
  expect(win).toHaveAttribute('data-unit-record', 'read-only');
  rerender(<QuickView order />);
  expect(win).not.toHaveAttribute('data-unit-record');
  rerender(<QuickView />);
  expect(win).toHaveAttribute('data-unit-record', 'read-only');
});

it('resets after switching the visible tab, and leaves a reading in place on re-render', () => {
  const { rerender } = render(<QuickView />);
  const body = screen.getByTestId('scroller');
  const panel = body.parentElement!;
  const observer = new MutationObserver(() => {});
  observer.observe(panel, {
    attributes: true,
    attributeFilter: ['data-unit-record'],
  });
  let offset = 49;
  Object.defineProperty(body, 'scrollTop', {
    get: () => offset,
    set: (next: number) => {
      if (tab('Details').getAttribute('aria-selected') === 'true')
        offset = next;
    },
  });
  fireEvent.click(tab('Details'));
  expect(offset).toBe(0);
  offset = 21;
  rerender(<QuickView />);
  expect(offset).toBe(21);
  expect(observer.takeRecords()).toHaveLength(0);
  observer.disconnect();
});
