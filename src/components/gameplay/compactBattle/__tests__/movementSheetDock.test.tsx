import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import {
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { GamePhase } from '@/types/gameplay';

import { orbitMapBounds } from '../../overlays/orbitMapBounds';
import { useMovementSheetDock } from '../useMovementSheetDock';
import { hosted, reach, size } from './sharedBattle.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const original = { width: window.innerWidth, height: window.innerHeight };
afterEach(() => {
  jest.restoreAllMocks();
  size(original.width, original.height);
});

function placeMark(actor: Element, id: string, box: DOMRect) {
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  marker.dataset.testid = id;
  actor.after(marker);
  jest.spyOn(marker, 'getBoundingClientRect').mockReturnValue(box);
  return marker;
}

/** Both corners cut the 188px record. The lower edge has 118px to spare. */
function summaryRecord(nameY: number, waypoint = false) {
  const root = React.createRef<HTMLDivElement>();
  render(
    <div ref={root}>
      <svg>
        <g data-token-map-position="" data-testid={'unit-token-' + playerId} />
        <g
          data-token-map-position=""
          data-testid={'unit-token-' + opponentId}
        />
      </svg>
      <div data-battle-panel="unit" data-testid="compact-panel">
        <div data-armor-table="" data-armor-overview="" />
        <div data-testid="weapons-section" hidden />
      </div>
    </div>,
  );
  const actor = screen.getByTestId('unit-token-' + playerId);
  jest
    .spyOn(actor, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(160, 610, 60, 50));
  jest
    .spyOn(
      screen.getByTestId('unit-token-' + opponentId),
      'getBoundingClientRect',
    )
    .mockReturnValue(new DOMRect(160, 120, 60, 60));
  placeMark(actor, 'tabletop-label', new DOMRect(160, nameY, 60, 24));
  if (waypoint)
    placeMark(actor, 'waypoint-marker-1-0', new DOMRect(160, 275, 60, 78));
  const sheet = screen.getByTestId('compact-panel');
  jest.spyOn(sheet, 'getBoundingClientRect').mockImplementation(() => {
    const height = parseFloat(sheet.style.maxHeight) || 188;
    const bottom = 782 - (parseFloat(sheet.style.bottom) || 0);
    return new DOMRect(
      8,
      sheet.style.placeSelf.startsWith('start') ? 62 : bottom - height,
      374,
      height,
    );
  });
  renderHook(() => useMovementSheetDock(root, 'unit', playerId, playerId, 0));
  return sheet;
}

it.each([
  [
    'stops at the nearest gap that fits the whole overview',
    390,
    false,
    '176px',
    '',
  ],
  [
    'passes a smaller gap above the mover to clear a name',
    454,
    false,
    '332px',
    '',
  ],
  [
    'uses the largest partial gap clear of the waypoint',
    418,
    true,
    '176px',
    '160px',
  ],
  ['keeps the edge if lifting cannot improve the fit', 471, true, '', '118px'],
] as const)('an armor overview %s', (_, y, waypoint, lift, limit) => {
  const sheet = summaryRecord(y, waypoint);
  expect(sheet.style.bottom).toBe(lift);
  expect(sheet.style.maxHeight).toBe(limit);
});

it('redocks only the open summary when switching tabs or expanding the lists under the same height cap', async () => {
  const sheet = summaryRecord(390);
  const armor = sheet.querySelector<HTMLElement>('[data-armor-table]')!;
  const weapons = screen.getByTestId('weapons-section');
  await act(async () => {
    armor.removeAttribute('data-armor-overview');
  });
  expect(sheet.style.maxHeight).toBe('118px');
  await act(async () => {
    armor.dataset.armorOverview = '';
  });
  expect(sheet.style.bottom).toBe('176px');
  await act(async () => {
    armor.hidden = true;
  });
  expect(sheet.style.bottom).toBe('');
  expect(sheet.style.maxHeight).toBe('118px');
  await act(async () => {
    weapons.hidden = false;
  });
  expect(sheet.style.bottom).toBe('176px');
  expect(sheet.style.maxHeight).toBe('');
  await act(async () => {
    weapons.dataset.fullNames = '';
  });
  expect(sheet.style.bottom).toBe('');
  expect(sheet.style.maxHeight).toBe('118px');
});

it('does not remeasure the record for a hidden or detached section', async () => {
  const sheet = summaryRecord(390);
  const weapons = screen.getByTestId('weapons-section');
  const measure = jest.mocked(sheet.getBoundingClientRect);
  measure.mockClear();
  await act(async () => {
    weapons.dataset.fullNames = '';
  });
  expect(measure).not.toHaveBeenCalled();
  await act(async () => {
    weapons.hidden = false;
    weapons.remove();
  });
  expect(measure).not.toHaveBeenCalled();
});

it.each([
  ['ignores the hidden pad below a free mover', 480, 160, '', '', false, ''],
  ['leaves the bottom edge to the mover', 670, 370, 'start', '', false, ''],
  ['clears a name below the enemy base', 380, 535, 'start', '', true, ''],
  [
    'lifts the weapon summary but keeps the scrolling details below the mover',
    560,
    160,
    '',
    '168px',
    false,
    '',
  ],
  [
    'fits just above the mover when the enemy occupies the top edge',
    670,
    90,
    '',
    '',
    false,
    '116px',
  ],
] as const)(
  'a phone record %s',
  async (_, moverY, enemyY, expected, limit, name, lift) => {
    size(390, 844);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    jest
      .spyOn(
        screen.getByTestId('unit-token-' + playerId),
        'getBoundingClientRect',
      )
      .mockReturnValue(new DOMRect(165, moverY, 60, 50));
    const enemy = screen.getByTestId('unit-token-' + opponentId);
    jest
      .spyOn(enemy, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(165, enemyY, 60, 50));
    if (name)
      placeMark(enemy, 'tabletop-label', new DOMRect(130, enemyY + 54, 85, 20));
    // The phone hides the pad but keeps its grid and the bottom-row actions.
    jest
      .spyOn(screen.getByTestId('order-corner'), 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(286, 688, 96, 148));
    const sheet = screen.getByTestId('compact-panel');
    jest
      .spyOn(sheet, 'getBoundingClientRect')
      .mockImplementation(
        () =>
          new DOMRect(
            8,
            sheet.style.placeSelf.startsWith('start') ? 62 : 594,
            374,
            188,
          ),
      );
    fireEvent.click(screen.getByTestId('compact-focus'));
    fireEvent.click(screen.getByTestId('compact-unit'));
    expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
    expect(screen.getByTestId('order-corner')).toHaveAttribute('data-away');
    if (limit) {
      fireEvent.click(screen.getByRole('tab', { name: 'Weapons' }));
      await waitFor(() => expect(sheet.style.bottom).toBe('226px'));
      expect(sheet.style.maxHeight).toBe('');
      fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
      await waitFor(() => expect(sheet.style.maxHeight).toBe(limit));
    }
    expect(sheet.style.placeSelf).toBe(expected);
    expect(sheet.style.maxHeight).toBe(limit);
    expect(sheet.style.bottom).toBe(lift);
  },
);

it.each([
  ['uses the gap for exactly a heading and one row', 370, '', '144px', '88px'],
  ['protects the mover when the gap is a pixel short', 369, 'start', '', ''],
] as const)('a short record %s', (_, y, dock, lift, limit) => {
  size(320, 568);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  const mover = screen.getByTestId('unit-token-' + playerId);
  jest
    .spyOn(mover, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(96, y, 60, 90));
  const enemy = screen.getByTestId('unit-token-' + opponentId);
  jest
    .spyOn(enemy, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(96, 80, 60, 90));
  placeMark(enemy, 'tabletop-label', new DOMRect(96, 250, 66, 24));
  const sheet = screen.getByTestId('compact-panel');
  jest
    .spyOn(sheet, 'getBoundingClientRect')
    .mockImplementation(
      () =>
        new DOMRect(
          4,
          sheet.style.placeSelf.startsWith('start') ? 58 : 397,
          312,
          113,
        ),
    );
  fireEvent.click(screen.getByTestId('compact-focus'));
  fireEvent.click(screen.getByTestId('compact-unit'));
  expect(sheet.style.placeSelf).toBe(dock);
  expect(sheet.style.bottom).toBe(lift);
  expect(sheet.style.maxHeight).toBe(limit);
  fireEvent.click(screen.getByTestId('compact-panel-close'));
  expect(sheet.style.bottom).toBe('');
  expect(sheet.style.maxHeight).toBe('');
});

it('ignores hidden map pieces and follows the visible Orbit name as the camera turns', async () => {
  size(390, 844);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  const mover = screen.getByTestId('unit-token-' + playerId);
  const hidden = new DOMRect(136, 661, 60, 50);
  const nodes = [
    mover,
    screen.getByTestId('unit-token-' + opponentId),
    placeMark(mover, 'waypoint-marker-1-0', hidden),
    placeMark(mover, 'tabletop-label', hidden),
  ];
  for (const node of nodes) {
    Object.defineProperty(node, 'checkVisibility', {
      value: (options?: { visibilityProperty?: boolean }) =>
        !options?.visibilityProperty,
    });
    jest.spyOn(node, 'getBoundingClientRect').mockReturnValue(hidden);
  }
  const orbit = document.createElement('div');
  orbit.dataset.testid = 'battle-view-3d';
  const name = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  name.dataset.testid = 'tabletop-label';
  name.dataset.unitId = opponentId;
  orbit.append(name);
  screen.getByTestId('hex-map-container').append(orbit);
  const tag = jest
    .spyOn(name, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(160, 320, 60, 20));
  const sheet = screen.getByTestId('compact-panel');
  jest
    .spyOn(sheet, 'getBoundingClientRect')
    .mockImplementation(
      () =>
        new DOMRect(8, sheet.style.placeSelf === 'start' ? 62 : 594, 374, 188),
    );
  fireEvent.click(screen.getByTestId('compact-focus'));
  fireEvent.click(screen.getByTestId('compact-unit'));
  expect(sheet.style.placeSelf).toBe('');
  tag.mockReturnValue(new DOMRect(160, 681, 60, 20));
  orbit.dataset.frameCount = '2';
  await waitFor(() => expect(sheet.style.placeSelf).toBe('start'));
  // The figure still occupies space when no name fits on that frame.
  tag.mockReturnValue(new DOMRect());
  orbitMapBounds.set(name, { x: 160, y: 114, width: 60, height: 60 });
  orbit.dataset.frameCount = '3';
  await waitFor(() => expect(sheet.style.placeSelf).toBe(''));
});

it('keeps the projected first waypoint clear without resizing the sheet for every animated dash', async () => {
  size(390, 844);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  const orbit = document.createElement('div');
  orbit.dataset.testid = 'battle-view-3d';
  const canvas = document.createElement('canvas');
  orbit.append(canvas);
  screen.getByTestId('hex-map-container').append(orbit);
  const sheet = screen.getByTestId('compact-panel');
  const measure = jest
    .spyOn(sheet, 'getBoundingClientRect')
    .mockImplementation(
      () =>
        new DOMRect(8, sheet.style.placeSelf === 'start' ? 62 : 594, 374, 188),
    );
  orbitMapBounds.set(canvas, { x: 250, y: 700, width: 44, height: 44 });
  fireEvent.click(screen.getByTestId('compact-focus'));
  fireEvent.click(screen.getByTestId('compact-unit'));
  expect(sheet.style.placeSelf).toBe('start');
  measure.mockClear();
  await act(async () => {
    orbit.dataset.frameCount = '2';
  });
  expect(measure).not.toHaveBeenCalled();
  orbitMapBounds.set(canvas, { x: 80, y: 140, width: 44, height: 44 });
  await act(async () => {
    orbit.dataset.frameCount = '3';
  });
  expect(sheet.style.placeSelf).toBe('');
  measure.mockClear();
  orbitMapBounds.delete(canvas);
  await act(async () => {
    orbit.dataset.frameCount = '4';
  });
  expect(measure).toHaveBeenCalled();
});

it('keeps the phone team list off the waypoint and the record off the mover without moving the map', () => {
  size(320, 568);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  const actor = screen.getByTestId('unit-token-' + playerId);
  const camera = screen.getByTestId('map-viewport-sizer');
  const view = camera.getAttribute('viewBox');
  expect(view).toBeTruthy();
  jest
    .spyOn(actor, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(164, 434, 40, 48));
  const marker = placeMark(
    actor,
    'waypoint-marker-1-0',
    new DOMRect(58, 430, 28, 28),
  );
  const panel = screen.getByTestId('compact-panel');
  jest.spyOn(panel, 'getBoundingClientRect').mockImplementation(() => {
    const team = panel.dataset.battlePanel === 'team';
    const height = team ? 89 : 113;
    const top = panel.style.placeSelf === 'start' ? 58 : 510 - height;
    return new DOMRect(4, top, team ? 148 : 312, height);
  });
  fireEvent.click(screen.getByTestId('compact-focus'));
  expect(panel).toHaveAttribute('data-battle-panel', 'team');
  expect(panel.style.placeSelf).toBe('start');
  expect(camera.getAttribute('viewBox')).toBe(view);
  // Only the wider record would cover the mover once the waypoint is gone.
  fireEvent.click(screen.getByTestId('compact-focus'));
  marker.remove();
  fireEvent.click(screen.getByTestId('compact-focus'));
  expect(panel).toHaveAttribute('data-battle-panel', 'team');
  expect(panel.style.placeSelf).toBe('');
  fireEvent.click(screen.getByTestId('compact-unit'));
  expect(panel).toHaveAttribute('data-battle-panel', 'unit');
  expect(panel.style.placeSelf).toBe('start');
  expect(camera.getAttribute('viewBox')).toBe(view);
  fireEvent.click(screen.getByTestId('compact-panel-close'));
  expect(panel.style.placeSelf).toBe('');
  expect(camera.getAttribute('viewBox')).toBe(view);
});

it.each([
  ['keeps a clear lower left', 550, 580, 610, 318, '', '', false],
  ['leaves the active miniature clear', 338, 580, 610, 318, 'start', '', false],
  ['leaves the first waypoint clear', 510, 580, 422, 318, 'start', '', false],
  [
    'uses the opposite rail when both left corners are blocked',
    338,
    350,
    422,
    318,
    'start end',
    '',
    false,
  ],
  [
    'scrolls a tall record above the pad',
    338,
    580,
    422,
    710,
    'start end',
    '642px',
    false,
  ],
  [
    'fits weapons between the enemy and the open pad but keeps details below the first step',
    338,
    372,
    418,
    318,
    '',
    '275px',
    true,
  ],
] as const)(
  'a movement sheet %s',
  async (_, actorX, actorY, stepX, height, expected, limit, enemy) => {
    size(1440, 900);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    const actor = screen.getByTestId('unit-token-' + playerId);
    jest
      .spyOn(actor, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(actorX - 32, actorY - 47, 64, 80));
    placeMark(
      actor,
      'waypoint-marker-1-0',
      new DOMRect(stepX - 14, 531, 28, 28),
    );
    if (enemy) {
      jest
        .spyOn(
          screen.getByTestId('unit-token-' + opponentId),
          'getBoundingClientRect',
        )
        .mockReturnValue(new DOMRect(930, 140, 105, 80));
    }
    jest
      .spyOn(screen.getByTestId('order-corner'), 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(1150, 708, 282, 184));
    const bounds = HTMLDivElement.prototype.getBoundingClientRect;
    jest
      .spyOn(HTMLDivElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLDivElement) {
        if (this.dataset.battlePanel !== 'unit') return bounds.call(this);
        const dock = this.style.placeSelf;
        return new DOMRect(
          dock.endsWith('end') ? 966 : 58,
          dock.startsWith('start') ? 62 : 838 - height,
          416,
          height,
        );
      });
    fireEvent.click(screen.getByTestId('compact-unit'));
    const sheet = screen.getByTestId('compact-panel');
    expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
    if (enemy) {
      fireEvent.click(screen.getByRole('tab', { name: 'Weapons' }));
      await waitFor(() => expect(sheet.style.bottom).toBe('134px'));
      expect(sheet.style.placeSelf).toBe('end');
      expect(sheet.style.maxHeight).toBe('');
      fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
      await waitFor(() => expect(sheet.style.bottom).toBe(''));
    }
    expect(sheet.style.placeSelf).toBe(expected);
    expect(sheet.style.maxHeight).toBe(limit);
    fireEvent.click(screen.getByTestId('compact-panel-close'));
    expect(sheet.style.placeSelf).toBe('');
    expect(sheet.style.maxHeight).toBe('');
  },
);
