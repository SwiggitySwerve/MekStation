/**
 * The hovered path and each new event bring the map a new route trace, and a
 * trace can move the +N marks. A map that knows its bands draws them, and the
 * names that keep off them, in the render that brings the trace.
 */
import { render, screen } from '@testing-library/react';
import React, { Profiler } from 'react';

import type { IMechToken } from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { IMovementTrace } from '../../turnSequence/movementTraceModel';

import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import { HexMapDisplay } from '../HexMapDisplay';
import { MovementMarkBounds } from '../TabletopContext';
import { sixHexReach } from './movementBands.test-helpers';

const origin = { q: 0, r: 2 };
const tokens: readonly IMechToken[] = [
  {
    unitId: 'a',
    name: 'Locust',
    designation: 'Locust',
    position: origin,
    side: GameSide.Player,
    unitType: TokenUnitType.Mech,
    weightClass: WeightClass.LIGHT,
    facing: Facing.North,
    isSelected: true,
    isValidTarget: false,
    isDestroyed: false,
  },
];
const { range, bands } = sixHexReach(origin);
// Straight routes north, one per column, so some of them cross a mark.
const routes: readonly IMovementTrace[] = [-3, -2, -1, 0, 1, 2, 3].map((q) => ({
  id: `route-${q}`,
  friendly: true,
  jumping: false,
  path: [2, 1, 0, -1, -2, -3].map((r) => ({ q, r })),
}));

it('commits once when a new trace moves the marks', () => {
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ left: 0, top: 0, width: 390, height: 600 } as DOMRect);
  let commits = 0;
  let kept: readonly { readonly x: number; readonly y: number }[] = [];
  const Kept = () => {
    kept = React.useContext(MovementMarkBounds);
    return null;
  };
  const board = (traces: readonly IMovementTrace[]) => (
    <Profiler id="map" onRender={() => (commits += 1)}>
      <HexMapDisplay
        mapId="band-commits"
        size={hexagonOf(6)}
        tokens={tokens}
        selectedHex={null}
        projectionMode="tabletop"
        movementRange={range}
        movementBands={bands}
        movementTraces={traces}
        svgOverlayChildren={
          <>
            <MovementBands cells={bands} traces={traces} />
            <Kept />
          </>
        }
      />
    </Profiler>
  );
  const places = () =>
    screen
      .getAllByTestId('movement-band-mark')
      .map((mark) => mark.getAttribute('transform'));
  const view = render(board([]));
  const before = places();
  const keptBefore = kept;
  commits = 0;
  view.rerender(board(routes));
  expect(places()).not.toEqual(before);
  expect(kept).not.toEqual(keptBefore);
  expect(kept).toHaveLength(before.length);
  expect(commits).toBe(1);
});
