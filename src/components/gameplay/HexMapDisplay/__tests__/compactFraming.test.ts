import type { MapIsometricRotationStep } from '@/types/gameplay';

import { HEX_WIDTH, HEX_HEIGHT, hexToPixel } from '@/constants/hexMap';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { projectMapPoint, TABLETOP_DEPTH } from '../projection';
import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';
import {
  buildMapViewBox,
  fitCameraToHexes,
  fitBoardCamera,
} from '../useMapInteraction.camera';
import { CameraFitRole } from '../useMapInteraction.focusPlacement';

function expectClearHexes(
  input: Parameters<typeof fitBoardCamera>[0],
  fit: NonNullable<ReturnType<typeof fitBoardCamera>>,
) {
  const { viewport, viewBox, hexes, insets = [] } = input;
  const { pan, zoom } = fit.target;
  const k = Math.min(
    viewport.width / viewBox.width,
    viewport.height / viewBox.height,
  );
  const pad = (HEX_WIDTH * k * zoom) / 2;
  for (const hex of hexes) {
    const p = projectMapPoint(
      hexToPixel(hex.q, hex.r),
      'tabletop',
      fit.rotation,
    );
    const x = viewport.width / 2 + (p.x * zoom + pan.x) * k;
    const y = viewport.height / 2 + (p.y * zoom + pan.y) * k;
    expect(
      Math.min(x, viewport.width - x, y, viewport.height - y),
    ).toBeGreaterThanOrEqual(pad - 1e-6);
    expect(
      insets.filter(
        (r) =>
          x + pad >= r.x &&
          x - pad <= r.x + r.width &&
          y + pad >= r.y &&
          y - pad <= r.y + r.height,
      ),
    ).toEqual([]);
  }
}

const hexes = [
  { q: 0, r: -5 },
  { q: -1, r: -4 },
  { q: 1, r: -5 },
  { q: 0, r: 5 },
  { q: 1, r: 5 },
];
const viewport = { width: 720, height: 320 };
const viewBox = buildMapViewBox(hexagonOf(9));
const layers = {
  projectionMode: 'tabletop',
  isometricRotationStep: 0,
  tabletop: createTabletopProjection(hexes, new Map(), 0),
} as const;
const insets = [
  { x: 8, y: 8, width: 128, height: 46 },
  { x: 595, y: 8, width: 117, height: 46 },
  { x: 8, y: 266, width: 94, height: 46 },
  { x: 584, y: 266, width: 128, height: 46 },
];
const landscape = { hexes, viewBox, viewport, layers, insets };
const normal = fitCameraToHexes(landscape)!;
it('uses the space above and below a centre-right weapon wheel while leaving room for targeted odds', () => {
  const size = { width: 390, height: 844 };
  const obstacles = [
    { x: 210, y: 333, width: 172, height: 178 },
    { x: 8, y: 480, width: 104, height: 242 },
    { x: 98, y: 55, width: 194, height: 71 },
  ];
  const positions = [
    { q: -2, r: -4 },
    { q: 0, r: -4 },
    { q: 1, r: -3 },
    { q: 0, r: -2 },
    { q: -2, r: 4 },
    { q: -1, r: 4 },
    { q: 0, r: 4 },
    { q: 1, r: 4 },
  ];
  const input = {
    hexes: positions,
    viewport: size,
    viewBox,
    layers,
    insets: obstacles,
    aiming: true,
  };
  const fit = fitBoardCamera(input, 'adaptive')!;
  const k = Math.min(size.width / viewBox.width, size.height / viewBox.height);
  expect(fit.target.zoom * k * HEX_WIDTH).toBeGreaterThan(31);
  for (const hex of positions) {
    const p = projectMapPoint(
      hexToPixel(hex.q, hex.r),
      'tabletop',
      fit.rotation,
    );
    const x = size.width / 2 + (p.x * fit.target.zoom + fit.target.pan.x) * k;
    const y = size.height / 2 + (p.y * fit.target.zoom + fit.target.pan.y) * k;
    expect(
      Math.min(x, size.width - x, y, size.height - y),
    ).toBeGreaterThanOrEqual(30);
    expect(
      obstacles.some(
        (r) =>
          x > r.x - 12 &&
          x < r.x + r.width + 12 &&
          y > r.y - 12 &&
          y < r.y + r.height + 12,
      ),
    ).toBe(false);
  }
});
it('keeps the board readable round the directional pad of a small phone', () => {
  // 320 by 480: the pad fills the lower right corner, not a whole column.
  const size = { width: 320, height: 480 };
  const pad = { x: 180, y: 296, width: 136, height: 136 };
  const cells = [
    { q: 0, r: -4 },
    { q: 0, r: 3 },
  ];
  const input = {
    hexes: cells,
    viewport: size,
    viewBox,
    layers,
    insets: [
      { x: 44, y: 14, width: 232, height: 24 },
      { x: 4, y: 432, width: 312, height: 44 },
      pad,
    ],
  };
  const beside = fitBoardCamera(input, 'adaptive')!;
  const fit = fitBoardCamera({ ...input, around: true }, 'adaptive')!;
  expect(fit.target.zoom).toBeGreaterThan(beside.target.zoom * 1.2);
  const k = Math.min(size.width / viewBox.width, size.height / viewBox.height);
  for (const hex of cells) {
    const p = projectMapPoint(
      hexToPixel(hex.q, hex.r),
      'tabletop',
      fit.rotation,
    );
    const x = size.width / 2 + (p.x * fit.target.zoom + fit.target.pan.x) * k;
    const y = size.height / 2 + (p.y * fit.target.zoom + fit.target.pan.y) * k;
    const underPad =
      x > pad.x && x < pad.x + pad.width && y > pad.y && y < pad.y + pad.height;
    expect(underPad).toBe(false);
  }
});
it('spends the long axis of a wide phone on the units, leaving their hexes clear', () => {
  const fit = fitBoardCamera(landscape, 'adaptive')!;
  expect([1, 5]).toContain(fit.rotation);
  const scale = Math.min(
    viewport.width / viewBox.width,
    viewport.height / viewBox.height,
  );
  expect(fit.target.zoom).toBeGreaterThan(normal.zoom * 1.4);
  expect(fit.target.zoom * scale * HEX_WIDTH).toBeGreaterThan(32);
});
it('keeps the original upright heading on a tall phone', () => {
  const fit = fitBoardCamera(
    { ...landscape, insets: [], viewport: { width: 320, height: 720 } },
    'adaptive',
  )!;
  expect(fit.rotation).toBe(0);
});
it.each([
  [
    'two headings tie without the panel',
    8,
    [
      [0, 5],
      [0, -3],
      [-3, -5],
      [3, 5],
      [2, -4],
      [-1, 3],
      [-3, -4],
    ],
  ],
  [
    'twelve units gain 3% by a turn, and 4% by turning back',
    10,
    [
      [2, 4],
      [-2, -5],
      [-1, 5],
      [1, -6],
      [3, 7],
      [2, -7],
      [-3, 4],
      [-3, -5],
      [2, 7],
      [2, -5],
      [3, 5],
      [1, -4],
    ],
  ],
])(
  'does not turn the board as the shot panel comes and goes: %s',
  (_, radius, cells) => {
    const panel = { x: 1040, y: 60, width: 392, height: 700 };
    let heading: MapIsometricRotationStep = 0;
    const headings = [false, true, false, true].map((open) => {
      heading = fitBoardCamera(
        {
          hexes: cells.map(([q, r]) => ({ q, r })),
          viewport: { width: 1440, height: 780 },
          viewBox: buildMapViewBox(hexagonOf(radius)),
          insets: open ? [panel] : [],
          aiming: open,
          layers: {
            projectionMode: 'tabletop',
            isometricRotationStep: heading,
          },
        },
        'adaptive',
      )!.rotation;
      return heading;
    });
    // The first fit still turns away from north, which gains more.
    expect(headings[0]).not.toBe(0);
    expect(new Set(headings).size).toBe(1);
  },
);
it('keeps every hex clear when aiming at the pan limit and prefers north when free to turn', () => {
  // The first slide at heading 5 would push the camera beyond its pan limit.
  const input = {
    hexes: [
      { q: -2, r: 5 },
      { q: -1, r: 5 },
      { q: 0, r: 5 },
      { q: 1, r: 5 },
      { q: -2, r: -3 },
      { q: -2, r: -2 },
      { q: 0, r: 0 },
      { q: 0, r: -2 },
    ],
    viewport: { width: 320, height: 568 },
    viewBox: buildMapViewBox(hexagonOf(10)),
    layers: { projectionMode: 'tabletop', isometricRotationStep: 5 },
    insets: [
      { x: 4, y: 4, width: 44, height: 176 },
      { x: 72, y: 51, width: 177, height: 71 },
      { x: 4, y: 271, width: 83, height: 151 },
      { x: 155, y: 195, width: 161, height: 178 },
      { x: 180, y: 420, width: 136, height: 52 },
      { x: 4, y: 425, width: 240, height: 44 },
    ],
    aiming: true,
  } as const;
  const fixed = fitBoardCamera(input, 'fixed')!;
  expect(fixed.rotation).toBe(5);
  // There is a reachable gap at 88% of the board scale. Keeping the grid's
  // first match would shrink to 66% and still leave four pieces covered.
  expect(fixed.target.zoom).toBeGreaterThanOrEqual(0.88);
  expect(fixed.target.zoom).toBeLessThanOrEqual(1);
  expectClearHexes(input, fixed);
  const adaptive = fitBoardCamera(input, 'adaptive')!;
  expect(adaptive).toMatchObject({
    rotation: 0,
    target: { zoom: 1 },
  });
  expectClearHexes(input, adaptive);
  // On a smaller board the whole-board fallback must respect the same limit.
  const small = { ...input, viewBox: buildMapViewBox(hexagonOf(6)) };
  const overview = fitBoardCamera(small, 'fixed')!;
  expectClearHexes(small, overview);
});
it('does not change ordinary map sizing or fit a withheld roster', () => {
  expect(fitBoardCamera(landscape, 'standard')).toEqual({
    rotation: 0,
    target: normal,
  });
  expect(fitBoardCamera({ ...landscape, hexes: [] }, 'adaptive')).toBeNull();
});

// A 740px landscape hosted board with both deployments and the Marauder's
// long run. The minimum zoom still leaves room left of the facing dial.
it.each([1, 5] as const)(
  'slides a minimum-zoom draft clear of the dial at heading %i',
  (heading) => {
    const size = { width: 740, height: 360 };
    const box = buildMapViewBox(hexagonOf(4));
    const cells = [
      { q: -2, r: 4 },
      { q: -2, r: -2 },
      { q: 3, r: -2 },
      { q: -4, r: 0 },
      { q: 0, r: -4 },
      { q: 1, r: -4 },
      { q: 4, r: -2 },
    ];
    const dock = [
      { x: 10, y: 10, width: 204, height: 46 },
      { x: 446, y: 12, width: 224, height: 48 },
      { x: 680, y: 12, width: 48, height: 188 },
      { x: 10, y: 306, width: 385, height: 44 },
      { x: 405, y: 210, width: 140, height: 140 },
      { x: 552, y: 247, width: 178, height: 103 },
    ];
    const fit = fitBoardCamera(
      {
        hexes: cells,
        viewport: size,
        insets: dock,
        viewBox: box,
        layers: { projectionMode: 'tabletop', isometricRotationStep: heading },
      },
      'fixed',
    )!;
    const k = Math.min(size.width / box.width, size.height / box.height);
    expect(fit.rotation).toBe(heading);
    expect(fit.target.zoom).toBe(1);
    const covered = cells.filter((h) => {
      const p = projectMapPoint(hexToPixel(h.q, h.r), 'tabletop', heading);
      const x = size.width / 2 + (p.x * fit.target.zoom + fit.target.pan.x) * k;
      const y =
        size.height / 2 + (p.y * fit.target.zoom + fit.target.pan.y) * k;
      return (
        x < 10 ||
        y < 10 ||
        x > size.width - 10 ||
        y > size.height - 10 ||
        dock.some(
          (r) =>
            x >= r.x - 10 &&
            x <= r.x + r.width + 10 &&
            y >= r.y - 10 &&
            y <= r.y + r.height + 10,
        )
      );
    });
    expect(covered).toEqual([]);
  },
);

it('moves a fully on-screen hosted destination out from under the round controls', () => {
  const size = { width: 1440, height: 850 };
  const box = buildMapViewBox(hexagonOf(5));
  const header = { x: 636, y: 8, width: 256, height: 44 };
  const destination = { q: 0, r: -5, fitRole: CameraFitRole.Destination };
  const fit = fitBoardCamera(
    {
      viewport: size,
      viewBox: box,
      layers,
      insets: [header],
      hexes: [{ q: -5, r: 2 }, { q: 5, r: -2 }, destination],
    },
    'fixed',
  )!;
  const scale = size.height / box.height;
  const point = layers.tabletop.screen(destination);
  const y =
    size.height / 2 + (point.y * fit.target.zoom + fit.target.pan.y) * scale;
  expect(y - (HEX_WIDTH * fit.target.zoom * scale) / 2).toBeGreaterThan(
    header.y + header.height,
  );
});

const hostInsets = (height: number) => [
  { x: 8, y: 8, width: 44, height: 200 },
  { x: 147, y: height - 52, width: 96, height: 44 },
  { x: 113.875, y: 8, width: 162.25, height: 44 },
  { x: 338, y: 8, width: 44, height: 200 },
  { x: 8, y: height - 96, width: 140.390625, height: 44 },
  { x: 120.90625, y: 58, width: 148.1875, height: 146 },
  { x: 8, y: 216, width: 248, height: height - 320 },
];

// The guest has no banner, and Details is wider and lower.
const guestInsets = [
  { x: 8, y: 8, width: 44, height: 200 },
  { x: 147, y: 615, width: 96, height: 44 },
  { x: 113.875, y: 8, width: 162.25, height: 44 },
  { x: 338, y: 8, width: 44, height: 200 },
  { x: 8, y: 571, width: 140.390625, height: 44 },
  { x: 109.203125, y: 58, width: 171.578125, height: 92 },
  { x: 8, y: 404.3125, width: 336, height: 158.6875 },
];

// The network banner leaves a 598 or 599 px field. The result and Details
// leave a strip only 12 px high, but there is room beside both rectangles.
it.each([
  {
    height: 598,
    radius: 8,
    hexes: [
      { q: -6, r: 2 },
      { q: 0, r: 8 },
    ],
  },
  {
    height: 599,
    radius: 8,
    hexes: [
      { q: -6, r: 2 },
      { q: 0, r: 8 },
    ],
  },
  {
    height: 598,
    radius: 5,
    hexes: [
      { q: 5, r: 0 },
      { q: -5, r: 0 },
    ],
  },
  {
    height: 599,
    radius: 8,
    hexes: [
      { q: 8, r: -2 },
      { q: -8, r: 2 },
    ],
  },
  // Neighbours on the edge of the map: the pan limit rules out most offsets.
  {
    height: 598,
    radius: 5,
    hexes: [
      { q: -5, r: 0 },
      { q: -5, r: 1 },
    ],
  },
  {
    height: 598,
    radius: 8,
    hexes: [
      { q: -8, r: 0 },
      { q: -8, r: 4 },
    ],
  },
  // Guest: the pan limit pushed the first slide back under a control.
  {
    height: 667,
    radius: 5,
    hexes: [
      { q: -3, r: -2 },
      { q: -2, r: 5 },
    ],
  },
])(
  'keeps both pieces clear of the finished sheet at height $height on a radius $radius map ($hexes)',
  ({ height, radius, hexes }) => {
    const viewport = { width: 390, height };
    const viewBox = buildMapViewBox(hexagonOf(radius));
    const insets = height > 600 ? guestInsets : hostInsets(height);
    const input = { hexes, viewBox, viewport, layers, insets };
    const fit = fitBoardCamera(input, 'fixed')!;
    expect(fit.rotation).toBe(0);
    expectClearHexes(input, fit);
  },
);

it('keeps the whole board when a full overlay leaves no placement at any scale', () => {
  expect(
    fitBoardCamera(
      {
        ...landscape,
        insets: [{ x: 0, y: 0, ...viewport }],
      },
      'fixed',
    )?.target,
  ).toEqual({ pan: { x: 0, y: 0 }, zoom: 1 });
});

it('fits the last playable row above the wide turn controls when the board fits the screen', () => {
  const board = generateHexesInRadius(5);
  const viewport = { width: 1440, height: 900 };
  const viewBox = buildMapViewBox(hexagonOf(5));
  const turn = { x: 674, y: 848, width: 92, height: 44 };
  const top = { x: 630, y: 8, width: 180, height: 44 };
  const pieces = [
    { q: 0, r: 3 },
    { q: 0, r: -5 },
  ];
  const input = {
    viewBox,
    viewport,
    board,
    hexes: pieces,
    layers,
    insets: [top, turn],
  };
  const { rotation, target } = fitBoardCamera(input, 'adaptive')!;
  const projection = createTabletopProjection(board, new Map(), rotation);
  const k = Math.min(
    viewport.width / viewBox.width,
    viewport.height / viewBox.height,
  );
  const rows = board.map(
    (h) =>
      viewport.height / 2 +
      (projection.screen(h).y * target.zoom + target.pan.y) * k,
  );
  const edge = (HEX_HEIGHT * TABLETOP_DEPTH * target.zoom * k) / 2;
  expect(Math.max(...rows) + edge).toBeLessThan(turn.y);
  expect(Math.min(...rows) - edge).toBeGreaterThan(top.y + top.height);
  expect(target.zoom * k * HEX_WIDTH).toBeGreaterThan(90);
});
