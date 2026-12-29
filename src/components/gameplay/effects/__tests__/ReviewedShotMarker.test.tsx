import { render, screen } from '@testing-library/react';
import React from 'react';

import { BattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { DESKTOP_SURFACE } from '@/components/gameplay/HexMapDisplay/__tests__/mapViewport.test-helpers';
import {
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { buildMapViewBox } from '@/components/gameplay/HexMapDisplay/useMapInteraction.camera';
import { TabletopLabels } from '@/components/gameplay/tabletop/TabletopLabels';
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

it.each([110, 335])(
  'keeps a finished roll beside its target at x=%i when the 390 × 480 shot panel blocks the bottom',
  (x) => {
    const target = { ...makeToken('whm', hex), name: 'Warhammer WHM-6R' };
    const scale = 390 / buildMapViewBox(4).width;
    const projection = createTabletopProjection([hex], new Map(), 0);
    // Map footprints are relative to the projected origin at the target.
    const y = 307;
    const panel = { x: 8 - x, y: 342 - y, width: 340, height: 84 };
    const result = {
      ...hit,
      shot: { ...hit.shot, targetId: 'whm', attackerId: 'blr' },
    };
    render(
      <svg>
        <BattleSurface.Provider
          value={{
            ...DESKTOP_SURFACE,
            desktop: false,
            phone: true,
            panel: 'log',
            finished: {},
          }}
        >
          <TabletopProjectionContext.Provider value={projection}>
            <TabletopScaleContext.Provider value={scale}>
              <TabletopLabels
                tokens={[target]}
                projection={projection}
                scale={scale}
                visibleRect={{
                  x: -x / scale,
                  y: -y / scale,
                  width: 390 / scale,
                  height: 480 / scale,
                }}
                overlayKeepouts={[panel]}
              >
                <ReviewedShotMarker
                  result={result}
                  tokens={[target]}
                  mapId="g"
                />
              </TabletopLabels>
            </TabletopScaleContext.Provider>
          </TabletopProjectionContext.Provider>
        </BattleSurface.Provider>
      </svg>,
    );
    const badge = screen
      .getByTestId('reviewed-shot-marker')
      .querySelector('rect')!;
    const transform = badge.parentElement!.getAttribute('transform')!;
    const [, dx, dy] = /^translate\(([-\d.]+) ([-\d.]+)\)$/.exec(transform)!;
    const left = x + Number(dx) + Number(badge.getAttribute('x'));
    const top = Number(dy) + Number(badge.getAttribute('y'));
    expect(top + Number(badge.getAttribute('height'))).toBeLessThan(panel.y);
    expect(left).toBeGreaterThan(0);
    expect(left + Number(badge.getAttribute('width'))).toBeLessThan(390);
    expect(Math.abs(Number(dx))).toBeGreaterThan(39);
  },
);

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
