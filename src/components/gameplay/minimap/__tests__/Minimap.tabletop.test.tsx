/**
 * The locator under the tabletop camera: it reads the map's one shared
 * projection, so the board silhouette, the viewport rectangle and the raised
 * contact dots line up with the main map at every camera angle, and clicks
 * and drags resolve through that same projection.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import type {
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { projectMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  type ITabletopProjection,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { hexToPixel, pixelToHex } from '@/constants/hexMap';
import { GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { Minimap } from '../Minimap';
import { minimapBoundsOf } from '../minimapGeometry';
import { COMPACT_INSET_BOX } from '../minimapInset';
import { token as mechToken } from './mechToken.test-helpers';

const RADIUS = 5;
const ROTATIONS: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];
const RAISED: IHexCoordinate = { q: 2, r: -1 };
const LOW: IHexCoordinate = { q: -2, r: 3 };

function terrain(): ReadonlyMap<string, IHexTerrain> {
  const entries: [IHexCoordinate, number][] = [
    [RAISED, 3],
    [{ q: 2, r: 0 }, 1],
    [LOW, -1],
  ];
  return new Map(
    entries.map(([coordinate, elevation]) => [
      coordToKey(coordinate),
      { coordinate, elevation, features: [] },
    ]),
  );
}

function projectionFor(step: MapIsometricRotationStep): ITabletopProjection {
  return createTabletopProjection(
    generateHexesInRadius(RADIUS),
    terrain(),
    step,
  );
}

function token(
  unitId: string,
  side: GameSide,
  extra: Partial<IUnitToken> = {},
): IUnitToken {
  return mechToken(unitId, side, {
    name: `Name ${unitId}`,
    position: RAISED,
    ...extra,
  });
}

interface IRenderArgs {
  readonly projection: ITabletopProjection | null;
  readonly tokens?: readonly IUnitToken[];
  readonly camera?: {
    readonly zoom: number;
    readonly pan: { readonly x: number; readonly y: number };
  };
}

function renderTabletop({ projection, tokens = [], camera }: IRenderArgs) {
  const onCenterAt = jest.fn();
  const onDragPan = jest.fn();
  render(
    <TabletopProjectionContext.Provider value={projection}>
      <Minimap
        size={hexagonOf(RADIUS)}
        tokens={tokens}
        camera={camera ?? { zoom: 1, pan: { x: 0, y: 0 } }}
        onCenterAt={onCenterAt}
        onDragPan={onDragPan}
      />
    </TabletopProjectionContext.Provider>,
  );
  const svg = screen.getByTestId('minimap-svg') as unknown as SVGSVGElement;
  const frame = {
    width: Number(svg.getAttribute('width')),
    height: Number(svg.getAttribute('height')),
  };
  svg.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: frame.width,
      bottom: frame.height,
      width: frame.width,
      height: frame.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return { svg, frame, onCenterAt, onDragPan };
}

function dotCentre(unitId: string): { x: number; y: number } {
  const dot = screen.getByTestId(`minimap-dot-${unitId}`);
  if (dot.tagName === 'polygon') {
    const [top, right, bottom, left] = dot
      .getAttribute('points')!
      .split(' ')
      .map((point) => point.split(',').map(Number));
    return { x: (right[0] + left[0]) / 2, y: (top[1] + bottom[1]) / 2 };
  }
  return {
    x: Number(dot.getAttribute('cx')),
    y: Number(dot.getAttribute('cy')),
  };
}

function rectCentre(): { x: number; y: number } {
  const rect = screen.getByTestId('minimap-viewport-rect');
  return {
    x: Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) / 2,
    y: Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2,
  };
}

/** jsdom has no PointerEvent; a MouseEvent carries the fields the map reads. */
function sendPointer(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  init: MouseEventInit,
): void {
  fireEvent(target, new MouseEvent(type, { bubbles: true, ...init }));
}

/** The camera pan that centres the main map on a projected screen point. */
function panOver(point: { x: number; y: number }, zoom: number) {
  return { x: -point.x * zoom, y: -point.y * zoom };
}

describe.each(ROTATIONS)('Tabletop locator at rotation step %i', (step) => {
  it('draws the projected board silhouette, not the flat board', () => {
    const projection = projectionFor(step);
    const { frame } = renderTabletop({ projection });
    const board = screen.getByTestId('minimap-board');
    expect(board).toHaveAttribute('data-projection', 'tabletop');
    expect(board).toHaveAttribute(
      'data-hex-count',
      String(generateHexesInRadius(RADIUS).length),
    );
    // The frame follows the projected board, so it is no longer the flat
    // board's aspect, and it still fills the locator's box on one side.
    const flat = minimapBoundsOf(hexagonOf(RADIUS));
    expect(
      Math.max(
        frame.width / COMPACT_INSET_BOX.width,
        frame.height / COMPACT_INSET_BOX.height,
      ),
    ).toBeCloseTo(1, 6);
    expect(frame.width / frame.height).not.toBeCloseTo(
      flat.width / flat.height,
      2,
    );
    // The top face of the raised hex sits on its lifted screen centre.
    const raisedTop = screen.getByTestId(`minimap-top-${RAISED.q}_${RAISED.r}`);
    const screenCentre = projection.screen(RAISED);
    expect(Number(raisedTop.getAttribute('data-cx'))).toBeCloseTo(
      screenCentre.x,
      6,
    );
    expect(Number(raisedTop.getAttribute('data-cy'))).toBeCloseTo(
      screenCentre.y,
      6,
    );
  });

  it('places contacts at their raised screen positions, matching the viewport rectangle', () => {
    const projection = projectionFor(step);
    const zoom = 6;
    renderTabletop({
      projection,
      tokens: [token('raised', GameSide.Player)],
      // The main camera centres on the raised hex's projected flat centre,
      // exactly as centerOn does.
      camera: {
        zoom,
        pan: panOver(
          projectMapPoint(hexToPixel(RAISED.q, RAISED.r), 'tabletop', step),
          zoom,
        ),
      },
    });
    const dot = dotCentre('raised');
    const rect = rectCentre();
    // The flat centre and the lifted centre differ only by the screen lift.
    const lift = projection.lift(RAISED);
    const frameScale =
      Number(screen.getByTestId('minimap-svg').getAttribute('width')) /
      Number(
        screen.getByTestId('minimap-board').getAttribute('data-world-width'),
      );
    expect(dot.x).toBeCloseTo(rect.x, 4);
    expect(dot.y).toBeCloseTo(rect.y - lift * frameScale, 4);
  });

  it('clicks resolve to the flat centre of the hex drawn under the cursor', () => {
    const projection = projectionFor(step);
    const zoom = 8;
    const far = { q: -RAISED.q, r: -RAISED.r };
    const { svg, onCenterAt } = renderTabletop({
      projection,
      tokens: [
        token('raised', GameSide.Player),
        token('low', GameSide.Opponent, { position: LOW }),
      ],
      camera: { zoom, pan: panOver(projection.screen(far), zoom) },
    });
    for (const [unitId, hex] of [
      ['raised', RAISED],
      ['low', LOW],
    ] as const) {
      onCenterAt.mockClear();
      const at = dotCentre(unitId);
      sendPointer(svg, 'pointerdown', { clientX: at.x, clientY: at.y });
      sendPointer(svg, 'pointerup', {});
      expect(onCenterAt).toHaveBeenCalledTimes(1);
      const world = onCenterAt.mock.calls[0][0] as { x: number; y: number };
      const flat = hexToPixel(hex.q, hex.r);
      expect(world.x).toBeCloseTo(flat.x, 6);
      expect(world.y).toBeCloseTo(flat.y, 6);
      expect(pixelToHex(world.x, world.y)).toEqual(hex);
    }
  });

  it('a click on the far part of a raised face picks that face, not the ground behind it', () => {
    const projection = projectionFor(step);
    const zoom = 8;
    const far = { q: -RAISED.q, r: -RAISED.r };
    const { svg, frame, onCenterAt } = renderTabletop({
      projection,
      tokens: [token('raised', GameSide.Player)],
      camera: { zoom, pan: panOver(projection.screen(far), zoom) },
    });
    const pxPerWorld =
      frame.width /
      Number(
        screen.getByTestId('minimap-board').getAttribute('data-world-width'),
      );
    // 14 world units above the lifted centre: still on the raised face, but
    // nearer the unlifted ground of the cell behind it than its own.
    expect(projection.lift(RAISED)).toBeGreaterThan(20);
    const at = dotCentre('raised');
    sendPointer(svg, 'pointerdown', {
      clientX: at.x,
      clientY: at.y - 14 * pxPerWorld,
    });
    const world = onCenterAt.mock.calls[0][0] as { x: number; y: number };
    expect(pixelToHex(world.x, world.y)).toEqual(RAISED);
  });

  it('drags send the projected screen delta the outline moved', () => {
    const projection = projectionFor(step);
    const zoom = 6;
    const { svg, frame, onDragPan } = renderTabletop({
      projection,
      camera: { zoom, pan: { x: 0, y: 0 } },
    });
    const worldWidth = Number(
      screen.getByTestId('minimap-board').getAttribute('data-world-width'),
    );
    const worldPerPx = worldWidth / frame.width;
    const start = rectCentre();
    sendPointer(svg, 'pointerdown', { clientX: start.x, clientY: start.y });
    sendPointer(svg, 'pointermove', {
      clientX: start.x + 10,
      clientY: start.y - 4,
    });
    sendPointer(svg, 'pointerup', {});
    const total = onDragPan.mock.calls.reduce(
      (sum, [d]: [{ x: number; y: number }]) => ({
        x: sum.x + d.x,
        y: sum.y + d.y,
      }),
      { x: 0, y: 0 },
    );
    expect(total.x).toBeCloseTo(10 * worldPerPx, 6);
    expect(total.y).toBeCloseTo(-4 * worldPerPx, 6);
  });
});

describe('Tabletop locator contacts', () => {
  it('never encodes a stale unit’s live model, status or hidden coordinates in a dot', () => {
    const stale = { fogStatus: 'lastKnown' as const, lastKnownPosition: LOW };
    renderTabletop({
      projection: projectionFor(1),
      tokens: [
        token('ghost', GameSide.Opponent, stale),
        token('still-unknown', GameSide.Opponent, {
          ...stale,
          isDestroyed: true,
        }),
        token('small', GameSide.Opponent, {
          ...stale,
          unitType: TokenUnitType.Infantry,
        }),
        token('hidden', GameSide.Opponent, { ...stale, fogStatus: 'hidden' }),
      ],
    });
    const base = screen.getByTestId('minimap-dot-ghost');
    expect(screen.getByTestId('minimap-dot-still-unknown')).toBeInTheDocument();
    expect(screen.getByTestId('minimap-dot-small').getAttribute('r')).toBe(
      base.getAttribute('r'),
    );
    expect(screen.queryByTestId('minimap-dot-hidden')).toBeNull();
  });
  it('never names a contact the viewer cannot see, and omits unplaced hidden units', () => {
    renderTabletop({
      projection: projectionFor(2),
      tokens: [
        token('seen', GameSide.Player),
        token('ghost', GameSide.Opponent, {
          fogStatus: 'lastKnown',
          lastKnownPosition: LOW,
          position: { q: 0, r: 0 },
        }),
        token('unplaced', GameSide.Opponent, { fogStatus: 'hidden' }),
      ],
    });
    const ghost = screen.getByTestId('minimap-dot-ghost');
    expect(ghost).toHaveAttribute(
      'aria-label',
      'Contact — Opponent (last known)',
    );
    fireEvent.mouseEnter(ghost);
    expect(screen.getByTestId('minimap').outerHTML).not.toContain('Name ghost');
    expect(screen.queryByTestId('minimap-dot-unplaced')).toBeNull();
    expect(screen.getByTestId('minimap-dot-seen')).toHaveAttribute(
      'aria-label',
      expect.stringContaining('Name seen'),
    );
  });
});

describe('Locator without the tabletop context', () => {
  it('keeps the flat board and flat click mapping', () => {
    const { svg, onCenterAt } = renderTabletop({
      projection: null,
      camera: { zoom: 8, pan: { x: 0, y: 0 } },
    });
    const board = screen.getByTestId('minimap-board');
    expect(board).not.toHaveAttribute('data-projection');
    sendPointer(svg, 'pointerdown', { clientX: 5, clientY: 5 });
    const bounds = minimapBoundsOf(hexagonOf(RADIUS));
    const world = onCenterAt.mock.calls[0][0] as { x: number; y: number };
    expect(world.x).toBeLessThan(bounds.minX + 60);
    expect(world.y).toBeLessThan(bounds.minY + 60);
    // An unsnapped point, exactly as before.
    expect(Number.isInteger(world.x)).toBe(false);
  });
});
