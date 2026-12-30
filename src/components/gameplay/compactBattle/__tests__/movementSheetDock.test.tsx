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

import { QuickView } from '../../__tests__/RecordSheetDisplay.quickView.test-helpers';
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

function inspectorBoard(readOnly = false) {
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
      <div data-testid="order-corner" />
      <div
        data-battle-panel="unit"
        data-testid="compact-panel"
        data-unit-record={readOnly ? 'read-only' : undefined}
      >
        {!readOnly && <div data-unit-order="" data-testid="c3-network-order" />}
        <div data-armor-table="" data-armor-overview="" />
        <div data-testid="weapons-section" hidden />
      </div>
    </div>,
  );
  return {
    root,
    actor: screen.getByTestId('unit-token-' + playerId),
    sheet: screen.getByTestId('compact-panel'),
  };
}

/** Both corners cut the 188px record. The lower edge has 118px to spare. */
function summaryRecord(nameY: number, waypoint = false, readOnly = false) {
  const { root, actor, sheet } = inspectorBoard(readOnly);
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

it('never docks a read-only record on open, tab changes or camera movement', async () => {
  const sheet = summaryRecord(418, true, true);
  const measure = jest.mocked(sheet.getBoundingClientRect);
  expect(measure).not.toHaveBeenCalled();
  await act(async () => {
    sheet.querySelector<HTMLElement>('[data-armor-table]')!.hidden = true;
    screen.getByTestId('weapons-section').hidden = false;
    screen
      .getByTestId('unit-token-' + playerId)
      .closest('svg')!
      .setAttribute('viewBox', '0 0 640 480');
  });
  expect(measure).not.toHaveBeenCalled();
});

it.each([true, false])(
  'tracks C3 changes in the same open record (order initially present: %s)',
  async (initial) => {
    const root = React.createRef<HTMLDivElement>();
    const board = (order: boolean) => (
      <div ref={root}>
        <svg>
          <g
            data-token-map-position=""
            data-testid={'unit-token-' + playerId}
          />
        </svg>
        <QuickView order={order} />
      </div>
    );
    const { rerender } = render(board(initial));
    const actor = screen.getByTestId('unit-token-' + playerId);
    jest
      .spyOn(actor, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(160, 660, 60, 50));
    const sheet = screen.getByTestId('scroller').parentElement!;
    const measure = jest
      .spyOn(sheet, 'getBoundingClientRect')
      .mockImplementation(
        () =>
          new DOMRect(
            8,
            sheet.style.placeSelf === 'start' ? 62 : 594,
            374,
            188,
          ),
      );
    const { unmount } = renderHook(() =>
      useMovementSheetDock(root, 'unit', playerId, playerId, 0),
    );
    for (const order of [initial, !initial, initial]) {
      await act(async () => {
        rerender(board(order));
      });
      expect(screen.getByTestId('scroller').parentElement).toBe(sheet);
      expect(sheet.dataset.unitRecord).toBe(order ? undefined : 'read-only');
      expect(sheet.style.placeSelf).toBe(order ? 'start' : '');
      measure.mockClear();
      await act(async () => {
        actor
          .closest('svg')!
          .setAttribute('viewBox', order ? '0 0 640 480' : '0 0 800 600');
      });
      expect(measure.mock.calls.length > 0).toBe(order);
    }
    unmount();
    expect(sheet.style.placeSelf).toBe('');
  },
);

it('releases the height cap and lift when the order leaves an open record', async () => {
  const sheet = summaryRecord(418, true);
  expect(sheet.style.maxHeight).toBe('160px');
  expect(sheet.style.bottom).toBe('176px');
  await act(async () => {
    sheet.dataset.unitRecord = 'read-only';
  });
  expect(sheet.style.maxHeight).toBe('');
  expect(sheet.style.bottom).toBe('');
});

it.each([320, 390, 1440])(
  'keeps the read-only record, plotted move and camera stable at %i px',
  async (width) => {
    const height = width === 320 ? 568 : 844;
    size(width, height);
    const peer = hosted(reach(GamePhase.Movement));
    render(<NetworkedGameSurface {...peer} />);
    const camera = screen.getByTestId('map-viewport-sizer');
    jest
      .spyOn(camera, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, width, height));
    const click = async (button: Element) => {
      await act(async () => {
        fireEvent.click(button);
      });
    };
    const { q, r } = peer.mirrorSession.currentState.units[playerId].position;
    await click(screen.getByTestId(`hex-${q}-${r - 1}`));
    await click(screen.getByTestId('unit-focus-label-' + playerId));
    const waypoint = screen.getByTestId(/^waypoint-marker-/);
    const view = camera.getAttribute('viewBox');
    expect(view).toBeTruthy();
    const focus = screen.getByTestId('compact-focus');
    expect(focus).toHaveAttribute('data-camera-focused', 'true');
    const name = focus.getAttribute('aria-label');
    expect(name).toBeTruthy();
    const actor = screen.getByTestId('unit-token-' + playerId);
    const overlap = new DOMRect(112, 430, 60, 50);
    jest.spyOn(actor, 'getBoundingClientRect').mockReturnValue(overlap);
    jest.spyOn(waypoint, 'getBoundingClientRect').mockReturnValue(overlap);
    placeMark(actor, 'tabletop-label', new DOMRect(112, 482, 66, 24));
    const bounds = HTMLDivElement.prototype.getBoundingClientRect;
    jest
      .spyOn(HTMLDivElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLDivElement) {
        if (this.dataset.testid !== 'compact-panel') return bounds.call(this);
        return new DOMRect(
          4,
          this.style.placeSelf.startsWith('start') ? 58 : 397,
          312,
          113,
        );
      });
    if (width < 480) {
      await click(focus);
      expect(camera.getAttribute('viewBox')).toBe(view);
      expect(screen.getByTestId('compact-panel').style.placeSelf).toBe('start');
    }
    await click(screen.getByTestId('compact-unit'));
    const sheet = screen.getByTestId('compact-panel');
    expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
    const expectStable = () => {
      expect(sheet.style.placeSelf).toBe('');
      expect(sheet.style.maxHeight).toBe('');
      expect(sheet.style.bottom).toBe('');
      expect(camera.getAttribute('viewBox')).toBe(view);
      expect(screen.getByTestId(/^waypoint-marker-/)).toBe(waypoint);
      expect(screen.getByTestId('compact-focus')).toHaveAttribute(
        'aria-label',
        name,
      );
      expect(screen.getByTestId('compact-focus')).toHaveAttribute(
        'data-camera-focused',
        'true',
      );
      expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    };
    expectStable();
    expect(sheet).toHaveAttribute('data-unit-record', 'read-only');
    for (const tab of ['Weapons', 'Details', 'Armor']) {
      const button = screen.getByRole('tab', { name: tab });
      await click(button);
      expect(button).toHaveAttribute('aria-selected', 'true');
      expectStable();
    }
    await click(screen.getByTestId('compact-panel-close'));
    expect(sheet).not.toHaveAttribute('data-unit-record');
    expectStable();
  },
);

it.each([
  ['uses the gap for exactly a heading and one row', 370, '', '144px', '88px'],
  ['protects the mover when the gap is a pixel short', 369, 'start', '', ''],
] as const)('a short team list %s', (_, y, dock, lift, limit) => {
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
  expect(sheet).toHaveAttribute('data-battle-panel', 'team');
  expect(sheet.style.placeSelf).toBe(dock);
  expect(sheet.style.bottom).toBe(lift);
  expect(sheet.style.maxHeight).toBe(limit);
  fireEvent.click(screen.getByTestId('compact-focus'));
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
  expect(sheet).toHaveAttribute('data-battle-panel', 'team');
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
  expect(sheet).toHaveAttribute('data-battle-panel', 'team');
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

it('keeps only the phone team list off the waypoint without moving the map', () => {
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
  expect(panel.style.placeSelf).toBe('');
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
  'an actionable movement sheet %s',
  async (_, actorX, actorY, stepX, height, expected, limit, enemy) => {
    const { root, actor, sheet } = inspectorBoard();
    sheet.querySelector<HTMLElement>('[data-armor-table]')!.hidden = true;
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
    jest.spyOn(sheet, 'getBoundingClientRect').mockImplementation(() => {
      const dock = sheet.style.placeSelf;
      return new DOMRect(
        dock.endsWith('end') ? 966 : 58,
        dock.startsWith('start') ? 62 : 838 - height,
        416,
        height,
      );
    });
    const { unmount } = renderHook(() =>
      useMovementSheetDock(root, 'unit', playerId, playerId, 1),
    );
    if (enemy) {
      screen.getByTestId('weapons-section').hidden = false;
      await waitFor(() => expect(sheet.style.bottom).toBe('134px'));
      expect(sheet.style.placeSelf).toBe('end');
      expect(sheet.style.maxHeight).toBe('');
      screen.getByTestId('weapons-section').hidden = true;
      await waitFor(() => expect(sheet.style.bottom).toBe(''));
    }
    expect(sheet.style.placeSelf).toBe(expected);
    expect(sheet.style.maxHeight).toBe(limit);
    unmount();
    expect(sheet.style.placeSelf).toBe('');
    expect(sheet.style.maxHeight).toBe('');
  },
);
