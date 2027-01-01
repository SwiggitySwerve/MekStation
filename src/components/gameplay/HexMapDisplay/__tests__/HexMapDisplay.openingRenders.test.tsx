/**
 * Opening a map draws its board once, at the heading the default camera
 * picks. Drawing it at north first and turning it before the paint shows the
 * same picture for twice the work.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import type { IUnitToken } from '@/types/gameplay';

import { GameSide, MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';
import { generateHexesInRadius } from '../renderHelpers';
import { makeFitToken as token } from './mapTokens.test-helpers';
import { stubSizerFromMount } from './mapViewport.test-helpers';

// Count every run of HexCell. The heading reaches it through a context, so a
// wrapper around it would miss those renders.
const mockCellRenders = { count: 0 };
jest.mock('../HexCell', () => {
  const actual = jest.requireActual('../HexCell');
  const draw = actual.HexCell.type as (
    props: Record<string, unknown>,
  ) => React.ReactNode;
  const Counting = React.memo(function CountingHexCell(
    props: Record<string, unknown>,
  ) {
    mockCellRenders.count += 1;
    return draw(props);
  });
  return { ...actual, HexCell: Counting };
});

const RADIUS = 7;
const CELLS = generateHexesInRadius(RADIUS).length;
const PHONE = { width: 390, height: 700 };

const pair = (
  own: IUnitToken['position'],
  enemy: IUnitToken['position'],
): IUnitToken[] => [
  token({ unitId: 'own', position: own }),
  token({ unitId: 'enemy', side: GameSide.Opponent, position: enemy }),
];
/** Far apart on a diagonal: a phone turns the board to stand them upright. */
const DIAGONAL = pair({ q: -5, r: 0 }, { q: 5, r: 0 });
const WRECK = token({
  unitId: 'wreck',
  position: { q: 1, r: 2 },
  isDestroyed: true,
});
/** One above the other already. */
const UPRIGHT = pair({ q: 0, r: -4 }, { q: 0, r: 4 });

let box = PHONE;
beforeEach(() => {
  box = PHONE;
  mockCellRenders.count = 0;
  stubSizerFromMount(() => box);
});
afterEach(() => jest.restoreAllMocks());

const map = (
  tokens: IUnitToken[],
  props: Partial<React.ComponentProps<typeof HexMapDisplay>> = {},
) => (
  <HexMapDisplay
    {...props}
    mapId="opening-renders"
    size={hexagonOf(RADIUS)}
    tokens={tokens}
    selectedHex={null}
    projectionMode="tabletop"
    edgeControls="camera"
  />
);

const heading = () =>
  screen
    .getByTestId('map-projection-layer')
    .getAttribute('data-isometric-rotation-step');
const cells = () =>
  Array.from(document.querySelectorAll('[data-hex]'), (cell) =>
    cell.getAttribute('data-hex'),
  );

const picture = () => ({
  cells: new Set(cells()).size,
  tokens: document.querySelectorAll('[data-token-map-position]').length,
  wrecks: document.querySelectorAll('[data-testid^="wreck-marker-"]').length,
});

describe('opening the map', () => {
  it('draws every hex once when the camera turns the board', () => {
    render(map(DIAGONAL));
    expect(heading()).not.toBe('0');
    expect(new Set(cells()).size).toBe(CELLS);
    expect(mockCellRenders.count).toBe(CELLS);
  });

  it('draws every hex once when the board stays north up', () => {
    render(map(UPRIGHT));
    expect(heading()).toBe('0');
    expect(new Set(cells()).size).toBe(CELLS);
    expect(mockCellRenders.count).toBe(CELLS);
  });

  it('draws the board without a laid-out viewport', () => {
    box = { width: 0, height: 0 };
    render(map(DIAGONAL));
    expect(heading()).toBe('0');
    expect(new Set(cells()).size).toBe(CELLS);
    expect(mockCellRenders.count).toBe(CELLS);
  });

  it('has the key to what the board paints in the same pass', () => {
    const reach = {
      hex: { q: -4, r: 0 },
      mpCost: 1,
      movementType: MovementType.Walk,
      reachable: true,
    };
    render(map(DIAGONAL, { movementRange: [reach] }));
    expect(screen.getByRole('group', { name: 'Map Key' })).toBeInTheDocument();
  });

  it.each([
    ['a phone', PHONE],
    ['no laid-out viewport', { width: 0, height: 0 }],
  ])(
    'has the board, its units and its wrecks before the first paint with %s',
    async (_, size) => {
      box = size;
      // act() also runs the effects that come after a paint, so use a plain
      // root. An observer runs right after the task that mounts the map.
      const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      const before = env.IS_REACT_ACT_ENVIRONMENT;
      env.IS_REACT_ACT_ENVIRONMENT = false;
      const host = document.body.appendChild(document.createElement('div'));
      const root = createRoot(host);
      try {
        const first = await new Promise<unknown>((resolve) => {
          new MutationObserver((_, observer) => {
            if (!host.querySelector('[data-testid="hex-grid"]')) return;
            observer.disconnect();
            resolve(picture());
          }).observe(host, { childList: true, subtree: true });
          root.render(map([...DIAGONAL, WRECK]));
        });
        expect(first).toEqual({ cells: CELLS, tokens: 3, wrecks: 1 });
      } finally {
        flushSync(() => root.unmount());
        host.remove();
        env.IS_REACT_ACT_ENVIRONMENT = before;
      }
    },
  );
});
