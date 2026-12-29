import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { playerId } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { GamePhase } from '@/types/gameplay';

import { hosted, reach, size } from './sharedBattle.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const original = { width: window.innerWidth, height: window.innerHeight };
afterEach(() => {
  jest.restoreAllMocks();
  size(original.width, original.height);
});

function placeWaypoint(actor: Element, box: DOMRect) {
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  marker.dataset.testid = 'waypoint-marker-1-0';
  actor.after(marker);
  jest.spyOn(marker, 'getBoundingClientRect').mockReturnValue(box);
  return marker;
}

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
  const marker = placeWaypoint(actor, new DOMRect(58, 430, 28, 28));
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
  ['keeps a clear lower left', 550, 580, 610, 318, '', ''],
  ['leaves the active miniature clear', 338, 580, 610, 318, 'start', ''],
  ['leaves the first waypoint clear', 510, 580, 422, 318, 'start', ''],
  [
    'uses the opposite rail when both left corners are blocked',
    338,
    350,
    422,
    318,
    'start end',
    '',
  ],
  [
    'scrolls a tall record above the pad',
    338,
    580,
    422,
    710,
    'start end',
    '642px',
  ],
] as const)(
  'a movement sheet %s',
  (_, actorX, actorY, stepX, height, expected, limit) => {
    size(1440, 900);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    const actor = screen.getByTestId('unit-token-' + playerId);
    jest
      .spyOn(actor, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(actorX - 32, actorY - 47, 64, 80));
    placeWaypoint(actor, new DOMRect(stepX - 14, 531, 28, 28));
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
          dock === 'start end' ? 966 : 58,
          dock ? 62 : 838 - height,
          416,
          height,
        );
      });
    fireEvent.click(screen.getByTestId('compact-unit'));
    const sheet = screen.getByTestId('compact-panel');
    expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
    expect(sheet.style.placeSelf).toBe(expected);
    expect(sheet.style.maxHeight).toBe(limit);
    fireEvent.click(screen.getByTestId('compact-panel-close'));
    expect(sheet.style.placeSelf).toBe('');
    expect(sheet.style.maxHeight).toBe('');
  },
);
