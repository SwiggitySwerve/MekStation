import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  TabletopFootprintsContext,
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { TabletopMech } from '@/components/gameplay/tabletop/TabletopMech';
import { visibleVolley } from '@/components/gameplay/turnSequence/TurnReadout';
import { Facing, GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { createAttackResolvedEvent } from '@/utils/gameplay/gameEvents';

import { ReviewedShotMarker } from '../ReviewedShotMarker';
import { makeToken } from './effectsToken.test-helpers';

const hex = { q: 0, r: 0 };
const [hit] = visibleVolley(
  {
    turn: 1,
    phase: GamePhase.End,
    status: GameStatus.Completed,
    sequencedTurns: true,
  },
  [createAttackResolvedEvent('g', 1, 1, 'whm', 'blr', 'PPC', 4, 4, true)],
);

it('keeps the reviewed roll off a pilot loss tag under its target', () => {
  const target = makeToken('blr', hex, GameSide.Opponent);
  const projection = createTabletopProjection([hex], new Map(), 0);
  const center = projection.screen(hex);
  const tag = { x: center.x - 60, y: center.y + 12, width: 120, height: 46 };
  render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        <TabletopFootprintsContext.Provider
          value={{ occupied: [tag], viewport: null }}
        >
          <ReviewedShotMarker result={hit} tokens={[target]} mapId="g" />
        </TabletopFootprintsContext.Provider>
      </TabletopProjectionContext.Provider>
    </svg>,
  );
  const marker = screen.getByTestId('reviewed-shot-marker');
  expect(marker).toHaveTextContent('4 / 4+');
  const transform = marker
    .querySelector('rect')!
    .parentElement!.getAttribute('transform')!;
  const [, x, y] = /^translate\(([-.\d]+) ([-.\d]+)\)$/.exec(transform)!;
  expect(
    Math.abs(Number(x)) >= 99 || Number(y) + 10 <= 12 || Number(y) - 10 >= 58,
  ).toBe(true);
});

it.each([
  [Facing.South, 0, 0.76],
  [Facing.North, 3, 1.4],
] as const)(
  'clears the painted facing arrow when reviewing a hit (facing %i, camera %i, scale %f)',
  (facing, rotation, scale) => {
    const target = {
      ...makeToken('blr', hex, GameSide.Opponent),
      name: 'BattleMaster',
      facing,
    };
    const projection = createTabletopProjection([hex], new Map(), rotation);
    render(
      <svg>
        <TabletopProjectionContext.Provider value={projection}>
          <TabletopScaleContext.Provider value={scale}>
            <TabletopMech
              token={target}
              projection={projection}
              destroyed={false}
            />
            <ReviewedShotMarker result={hit} tokens={[target]} mapId="g" />
          </TabletopScaleContext.Provider>
        </TabletopProjectionContext.Provider>
      </svg>,
    );
    const arrow = screen.getByTestId('tabletop-mech-wedge');
    const halo = arrow.previousElementSibling!;
    const tip = Math.max(
      ...arrow
        .getAttribute('points')!
        .split(' ')
        .map((xy) => Number(xy.split(',')[1])),
    );
    const bottom =
      (tip + Number(halo.getAttribute('stroke-width')) / 2) * scale;
    const marker = screen.getByTestId('reviewed-shot-marker');
    expect(marker).toHaveTextContent('4 / 4+');
    const badge = marker.querySelector('rect')!;
    const transform = badge.parentElement!.getAttribute('transform')!;
    const offset = Number(/^translate\(0 ([\d.]+)\)$/.exec(transform)![1]);
    expect(offset + Number(badge.getAttribute('y'))).toBeGreaterThan(bottom);
    const pointer = marker.querySelector('path')!.getAttribute('d')!;
    expect(offset + Number(pointer.split('V')[1])).toBeGreaterThan(bottom);
  },
);
