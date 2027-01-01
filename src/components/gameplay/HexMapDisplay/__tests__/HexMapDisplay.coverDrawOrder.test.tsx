/**
 * Cover marks are ground paint: a unit, its code and its facing marker stay
 * on top of them in every flat view and at every camera heading.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import { GameSide } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  Facing,
  HexMapDisplay,
  TerrainType,
  fireEvent,
  makeToken,
  render,
  resetAnimationQueueAroundEach,
  screen,
} from './HexMapDisplay.movementAnimation.test-helpers';

const UNIT_HEX = { q: 0, r: 0 };
const HEXES = [
  UNIT_HEX,
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

function openMap(view?: 'projection-toggle' | 'projection-tabletop') {
  render(
    <HexMapDisplay
      mapId="cover-draw-order"
      size={hexagonOf(1)}
      tokens={[
        makeToken({
          unitId: 'unit',
          designation: 'AAD',
          side: GameSide.Player,
          position: UNIT_HEX,
          facing: Facing.North,
        }),
      ]}
      selectedHex={null}
      hexTerrain={HEXES.map((coordinate) => ({
        coordinate,
        elevation: 0,
        features: [{ type: TerrainType.HeavyWoods, level: 2 }],
      }))}
    />,
  );
  if (view) fireEvent.click(screen.getByTestId(view));
  fireEvent.click(screen.getByTestId('overlay-toggle-cover'));
}

const cover = ({ q, r }: { q: number; r: number }) =>
  screen.getByTestId(`cover-overlay-hex-${q}-${r}`);

/** SVG paints in document order, so a later element covers an earlier one. */
function paintsAfter(later: Element, earlier: Element): boolean {
  return Boolean(
    earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe('cover marks and units', () => {
  resetAnimationQueueAroundEach();

  it.each([
    ['top-down', undefined],
    ['tabletop', 'projection-tabletop'],
  ] as const)('paints the unit over every cover mark in %s', (_, view) => {
    openMap(view);
    const unit = screen.getByTestId('unit-token-unit');
    for (const hex of HEXES) expect(paintsAfter(unit, cover(hex))).toBe(true);
  });

  it('paints the unit over the cover on its own hex at every isometric heading', () => {
    openMap('projection-toggle');
    for (let step = 0; step < 6; step++) {
      expect(
        paintsAfter(screen.getByTestId('unit-token-unit'), cover(UNIT_HEX)),
      ).toBe(true);
      fireEvent.click(screen.getByTestId('projection-rotate-right'));
    }
  });

  it('paints each isometric cover mark with its own hex, once and over the ground', () => {
    openMap('projection-toggle');
    for (const hex of HEXES) {
      // getByTestId also proves that no second copy is drawn over the units.
      const mark = cover(hex);
      expect(
        screen.getByTestId(`isometric-scene-hex-${hex.q}-${hex.r}`),
      ).toContainElement(mark);
      expect(
        paintsAfter(mark, screen.getByTestId(`hex-${hex.q}-${hex.r}`)),
      ).toBe(true);
      expect(mark).toHaveAttribute('data-cover-level', 'full');
      expect(mark).toHaveAttribute('pointer-events', 'none');
    }
    fireEvent.click(screen.getByTestId('overlay-toggle-cover'));
    expect(screen.queryByTestId('cover-overlay-hex-0-0')).toBeNull();
  });
});
