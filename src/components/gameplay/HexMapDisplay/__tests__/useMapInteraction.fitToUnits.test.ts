import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { HEX_SIZE, hexToPixel, MECH_SPRITE_DIAMETER } from '@/constants/hexMap';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { projectMapPoint } from '../projection';
import {
  buildMapViewBox,
  cameraViewBox,
  FIT_MAX_TOKEN_PX,
  FIT_PADDING,
  fitCameraToHexes,
  MIN_FIT_ZOOM_GAIN,
  type CameraLayerProjection,
  type ViewBox,
} from '../useMapInteraction.camera';

const TOP_DOWN: CameraLayerProjection = {
  projectionMode: 'topDown',
  isometricRotationStep: 0,
};
const VIEWPORT = { width: 900, height: 600 };
const BOARD = buildMapViewBox(7);

/** The world rectangle a viewport-sized svg shows (xMidYMid meet). */
function visibleWorld(
  camera: { pan: { x: number; y: number }; zoom: number },
  viewBox: ViewBox,
  viewport: { width: number; height: number },
): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pxPerUnit: number;
} {
  const v = cameraViewBox({ ...camera, viewBox });
  const k = Math.min(viewport.width / v.width, viewport.height / v.height);
  const cx = v.x + v.width / 2;
  const cy = v.y + v.height / 2;
  const halfW = viewport.width / k / 2;
  const halfH = viewport.height / k / 2;
  return {
    minX: cx - halfW,
    maxX: cx + halfW,
    minY: cy - halfH,
    maxY: cy + halfH,
    pxPerUnit: k,
  };
}

function worldOf(hex: IHexCoordinate, layers = TOP_DOWN) {
  return projectMapPoint(
    hexToPixel(hex.q, hex.r),
    layers.projectionMode,
    layers.isometricRotationStep,
  );
}

/** Smallest gap between the padded unit box and the visible edge, per side. */
function margins(
  hexes: readonly IHexCoordinate[],
  camera: { pan: { x: number; y: number }; zoom: number },
  layers = TOP_DOWN,
) {
  const seen = visibleWorld(camera, BOARD, VIEWPORT);
  const pts = hexes.map((h) => worldOf(h, layers));
  return {
    left: Math.min(...pts.map((p) => p.x)) - seen.minX,
    right: seen.maxX - Math.max(...pts.map((p) => p.x)),
    top: Math.min(...pts.map((p) => p.y)) - seen.minY,
    bottom: seen.maxY - Math.max(...pts.map((p) => p.y)),
    pxPerUnit: seen.pxPerUnit,
  };
}

function token(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'u',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'U',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

describe('fitCameraToHexes', () => {
  // Wide enough that the fit, not the token cap, sets the zoom.
  const spread: IHexCoordinate[] = [
    { q: -5, r: 2 },
    { q: 5, r: -3 },
    { q: 0, r: 5 },
  ];

  it('frames every unit with at least the padding, tight on one axis', () => {
    const camera = fitCameraToHexes({
      hexes: spread,
      layers: TOP_DOWN,
      viewBox: BOARD,
      viewport: VIEWPORT,
    });
    expect(camera).not.toBeNull();
    const m = margins(spread, camera!);
    for (const side of [m.left, m.right, m.top, m.bottom]) {
      expect(side).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
    }
    // The limiting axis has exactly the padding on both sides (centred).
    const tightX = Math.abs(m.left - FIT_PADDING) < 1e-6;
    const tightY = Math.abs(m.top - FIT_PADDING) < 1e-6;
    expect(tightX || tightY).toBe(true);
    if (tightX) expect(m.right).toBeCloseTo(FIT_PADDING, 6);
    if (tightY) expect(m.bottom).toBeCloseTo(FIT_PADDING, 6);
  });

  it('zooms in past the whole-board view for a small group', () => {
    const camera = fitCameraToHexes({
      hexes: spread,
      layers: TOP_DOWN,
      viewBox: BOARD,
      viewport: VIEWPORT,
    })!;
    expect(camera.zoom).toBeGreaterThan(1);
  });

  it('caps the zoom so one unit is drawn no larger than the token cap', () => {
    const camera = fitCameraToHexes({
      hexes: [{ q: 2, r: -1 }],
      layers: TOP_DOWN,
      viewBox: BOARD,
      viewport: VIEWPORT,
    })!;
    const { pxPerUnit } = margins([{ q: 2, r: -1 }], camera);
    expect(MECH_SPRITE_DIAMETER * pxPerUnit).toBeCloseTo(FIT_MAX_TOKEN_PX, 6);
    // ...and centred on that unit.
    const m = margins([{ q: 2, r: -1 }], camera);
    expect(m.left).toBeCloseTo(m.right, 6);
    expect(m.top).toBeCloseTo(m.bottom, 6);
  });

  it('never zooms out past the whole board to honour the token cap', () => {
    // A radius-2 board in a big viewport: at zoom 1 a token is already
    // larger than the cap, so the cap must not push the camera out.
    const small = buildMapViewBox(2);
    const big = { width: 1150, height: 1273 };
    const camera = fitCameraToHexes({
      hexes: [{ q: 1, r: 0 }],
      layers: TOP_DOWN,
      viewBox: small,
      viewport: big,
    })!;
    const k = Math.min(big.width / small.width, big.height / small.height);
    expect(MECH_SPRITE_DIAMETER * k).toBeGreaterThan(FIT_MAX_TOKEN_PX);
    expect(camera.zoom).toBe(1);
  });

  it('still fits units spread across the whole board', () => {
    const corners: IHexCoordinate[] = [
      { q: -7, r: 0 },
      { q: 7, r: 0 },
      { q: 0, r: -7 },
      { q: 0, r: 7 },
    ];
    const camera = fitCameraToHexes({
      hexes: corners,
      layers: TOP_DOWN,
      viewBox: BOARD,
      viewport: VIEWPORT,
    })!;
    // They need the whole board, so they get exactly the whole-board view
    // (never zoomed out further), with every unit's hex fully on screen.
    expect(camera).toEqual({ pan: { x: 0, y: 0 }, zoom: 1 });
    const m = margins(corners, camera);
    for (const side of [m.left, m.right, m.top, m.bottom]) {
      expect(side).toBeGreaterThanOrEqual(HEX_SIZE);
    }
  });

  describe('minimum zoom gain', () => {
    // A column of units up and down the board: only the vertical span limits.
    const column = (r: number): IHexCoordinate[] => [
      { q: 0, r: -r },
      { q: 0, r },
    ];
    const paddedHeight = (hexes: readonly IHexCoordinate[]) => {
      const ys = hexes.map((h) => worldOf(h).y);
      return Math.max(...ys) - Math.min(...ys) + 2 * FIT_PADDING;
    };
    /** A board on which `column(4)` fits at exactly `gain` (token cap 2x). */
    const boardFittingAt = (gain: number) => {
      const height = gain * paddedHeight(column(4));
      const width = height * 1.5;
      return {
        viewBox: { x: -width / 2, y: -height / 2, width, height },
        viewport: { width: width / 2, height: height / 2 },
      };
    };

    it('keeps the whole-board camera when the fit gains under the minimum', () => {
      const camera = fitCameraToHexes({
        hexes: column(5),
        layers: TOP_DOWN,
        viewBox: BOARD,
        viewport: VIEWPORT,
      });
      expect(camera).toEqual({ pan: { x: 0, y: 0 }, zoom: 1 });
    });

    it('fits as before when the fit gains the minimum or more', () => {
      const hexes = column(4);
      const camera = fitCameraToHexes({
        hexes,
        layers: TOP_DOWN,
        viewBox: BOARD,
        viewport: VIEWPORT,
      })!;
      const k = Math.min(
        VIEWPORT.width / BOARD.width,
        VIEWPORT.height / BOARD.height,
      );
      expect(camera.zoom).toBeGreaterThanOrEqual(MIN_FIT_ZOOM_GAIN);
      expect(camera.zoom).toBeCloseTo(
        VIEWPORT.height / (k * paddedHeight(hexes)),
        9,
      );
      const m = margins(hexes, camera);
      expect(m.top).toBeCloseTo(FIT_PADDING, 6);
      expect(m.bottom).toBeCloseTo(FIT_PADDING, 6);
    });

    it('fits at exactly the minimum gain and not just under it', () => {
      const at = boardFittingAt(MIN_FIT_ZOOM_GAIN);
      const atCamera = fitCameraToHexes({
        hexes: column(4),
        layers: TOP_DOWN,
        ...at,
      })!;
      expect(atCamera.zoom).toBe(MIN_FIT_ZOOM_GAIN);

      const under = boardFittingAt(MIN_FIT_ZOOM_GAIN - 1e-9);
      expect(
        fitCameraToHexes({ hexes: column(4), layers: TOP_DOWN, ...under }),
      ).toEqual({ pan: { x: 0, y: 0 }, zoom: 1 });
    });
  });

  it('frames the projected positions in the isometric view', () => {
    const iso: CameraLayerProjection = {
      projectionMode: 'isometric2d',
      isometricRotationStep: 2,
    };
    const camera = fitCameraToHexes({
      hexes: spread,
      layers: iso,
      viewBox: BOARD,
      viewport: VIEWPORT,
    })!;
    const m = margins(spread, camera, iso);
    for (const side of [m.left, m.right, m.top, m.bottom]) {
      expect(side).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
    }
  });

  it('returns null with no units or no measured viewport (whole-board fallback)', () => {
    expect(
      fitCameraToHexes({
        hexes: [],
        layers: TOP_DOWN,
        viewBox: BOARD,
        viewport: VIEWPORT,
      }),
    ).toBeNull();
    expect(
      fitCameraToHexes({
        hexes: spread,
        layers: TOP_DOWN,
        viewBox: BOARD,
        viewport: { width: 0, height: 0 },
      }),
    ).toBeNull();
  });
});

describe('viewerKnownTokenHexes (the fog-safe fit list)', () => {
  const own = token({ unitId: 'own', position: { q: -1, r: 0 } });
  const visible = token({
    unitId: 'enemy-visible',
    side: GameSide.Opponent,
    fogStatus: 'visible',
    position: { q: 1, r: 0 },
  });
  const ghost = token({
    unitId: 'enemy-ghost',
    side: GameSide.Opponent,
    fogStatus: 'lastKnown',
    position: { q: 6, r: -6 },
    lastKnownPosition: { q: 2, r: -1 },
  });
  const hidden = token({
    unitId: 'enemy-hidden',
    side: GameSide.Opponent,
    fogStatus: 'hidden',
    position: { q: -7, r: 7 },
  });

  it('keeps own and visible live hexes and the last-known hex, never a live fogged hex', () => {
    expect(viewerKnownTokenHexes([own, visible, ghost, hidden])).toEqual([
      { q: -1, r: 0 },
      { q: 1, r: 0 },
      { q: 2, r: -1 },
    ]);
  });

  it('drops a last-known contact with no recorded hex (fails closed)', () => {
    const unrecorded = token({
      unitId: 'enemy-unrecorded',
      side: GameSide.Opponent,
      fogStatus: 'lastKnown',
      position: { q: 7, r: -7 },
    });
    expect(viewerKnownTokenHexes([own, unrecorded])).toEqual([{ q: -1, r: 0 }]);
  });

  it('a hidden unit far away does not widen the fit', () => {
    const fit = (tokens: readonly IUnitToken[]) =>
      fitCameraToHexes({
        hexes: viewerKnownTokenHexes(tokens),
        layers: TOP_DOWN,
        viewBox: BOARD,
        viewport: VIEWPORT,
      });
    expect(fit([own, visible, ghost, hidden])).toEqual(
      fit([own, visible, ghost]),
    );
    // The ghost's live hex (6,-6) would have widened it.
    expect(fit([own, visible, ghost])).not.toEqual(
      fit([own, visible, { ...ghost, fogStatus: 'visible' }]),
    );
  });
});
