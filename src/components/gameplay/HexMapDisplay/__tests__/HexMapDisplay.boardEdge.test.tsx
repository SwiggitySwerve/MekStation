/** What lies on, before and behind the line at the edge of the Tabletop. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { boardHexes, hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { missionExitHexes } from '@/utils/gameplay/objectives/battleMission';

import { HexMapDisplay } from '../HexMapDisplay';
import { stubSizerFromMount } from './mapViewport.test-helpers';

const SIZE = hexagonOf(4);
const onHexClick = jest.fn();
const onHexHover = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  stubSizerFromMount(() => ({ width: 800, height: 600 }));
  render(
    <HexMapDisplay
      mapId="board-edge"
      size={SIZE}
      tokens={[]}
      selectedHex={null}
      projectionMode="tabletop"
      onHexClick={onHexClick}
      onHexHover={onHexHover}
      mission={{
        kind: 'breakthrough',
        attacker: 'player',
        exit: { edge: 'north', percent: 50, unitIds: [] },
      }}
    />,
  );
});
afterEach(() => jest.restoreAllMocks());

const isAfter = (later: Element, earlier: Element) =>
  (earlier.compareDocumentPosition(later) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

it('keeps the exit edge on top of the line, on the last playable hexes', () => {
  const exits = missionExitHexes('north', SIZE);
  expect(exits.length).toBeGreaterThan(3);
  for (const { q, r } of exits) {
    const line = screen
      .getByTestId(`tabletop-tile-${q}-${r}`)
      .querySelector('[data-testid="tabletop-tile-rim"]')!;
    const mark = screen.getByTestId(`mission-exit-hex-${q},${r}`);
    expect(isAfter(mark, line)).toBe(true);
  }
  expect(
    within(screen.getByTestId('mission-exit-layer')).getByText('Exit Edge'),
  ).toBeInTheDocument();
});

it('draws the land below the board, and no hex of it can be chosen', () => {
  const land = screen.getByTestId('board-surround');
  const board = new Set(boardHexes(SIZE).map(coordToKey));
  const cells = Array.from(document.querySelectorAll('[data-hex]'));
  for (const cell of cells)
    expect(board.has(cell.getAttribute('data-hex')!)).toBe(true);
  expect(isAfter(cells[0], land)).toBe(true);
  expect(land).toHaveAttribute('pointer-events', 'none');
  const path = land.querySelector('path')!;
  fireEvent.mouseEnter(path);
  fireEvent.click(path);
  expect(onHexClick).not.toHaveBeenCalled();
  expect(onHexHover).not.toHaveBeenCalled();
  // A hex of the board answers the same events.
  const hex = screen.getByTestId('hex-0-0');
  fireEvent.mouseEnter(hex);
  fireEvent.click(hex);
  expect(onHexClick).toHaveBeenCalledTimes(1);
});
