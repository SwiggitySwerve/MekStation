/** @spec docs/features/playing-a-battle.md */
import React from 'react';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { projectMapPoint, rotateMapPoint } from '../projection';
import { hexToPixel } from '../renderHelpers';
import {
  HexMapDisplay,
  TerrainType,
  fireEvent,
  render,
  resetAnimationQueueAroundEach,
  screen,
} from './HexMapDisplay.movementAnimation.test-helpers';

const hex = { q: 1, r: 0 };

// This board does not use the live battle HUD. The SVG must have the
// correct angle even when there are no directional controls outside it.
function openMap() {
  render(
    <HexMapDisplay
      mapId="isometric-ground"
      size={hexagonOf(1)}
      tokens={[]}
      selectedHex={null}
      hexTerrain={[
        {
          coordinate: hex,
          elevation: 2,
          features: [{ type: TerrainType.HeavyWoods, level: 2 }],
        },
      ]}
    />,
  );
  fireEvent.click(screen.getByTestId('projection-toggle'));
}

function turn() {
  fireEvent.click(screen.getByTestId('projection-rotate-right'));
}

describe('isometric ground detail at every heading', () => {
  resetAnimationQueueAroundEach();

  it('keeps each level centred on its own hex and its drop aligned with the wall', () => {
    openMap();
    for (let step = 0; step < 6; step++) {
      const stack = screen.getByTestId('hex-elevation-stack-1-0');
      const transform = stack.getAttribute('transform');
      const [degrees, cx, cy] = transform
        ? transform.slice('rotate('.length, -1).split(/[ ,]+/).map(Number)
        : [0, hexToPixel(hex).x, hexToPixel(hex).y];
      expect({ x: cx, y: cy }).toEqual(hexToPixel(hex));
      const relative = rotateMapPoint({ x: 0, y: 1 }, degrees / 60);
      const visible = projectMapPoint(relative, 'isometric2d', step);
      const expected = projectMapPoint({ x: 0, y: 1 }, 'isometric2d', 0);
      expect(visible.x).toBeCloseTo(expected.x);
      expect(visible.y).toBeCloseTo(expected.y);
      turn();
    }
  });

  it('keeps printed trunks upright without a separate battle controls provider', () => {
    openMap();
    for (let step = 0; step < 6; step++) {
      const fir = screen
        .getByTestId('terrain-symbol-heavy-woods')
        .querySelector('[data-tree="fir"]')!;
      const [, , x, y] = fir
        .getAttribute('transform')!
        .slice(7, -1)
        .split(/[ ,]+/)
        .map(Number);
      const down = projectMapPoint({ x, y }, 'isometric2d', step);
      expect(down.x).toBeCloseTo(0, 2);
      expect(down.y).toBeGreaterThan(0);
      turn();
    }
  });
});
