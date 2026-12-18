/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { HEX_WIDTH, hexToPixel } from '@/constants/hexMap';

import { projectMapPoint } from '../projection';
import { createTabletopProjection } from '../tabletopProjection';
import {
  buildMapViewBox,
  fitCameraToHexes,
  fitBoardCamera,
} from '../useMapInteraction.camera';

const hexes = [
  { q: 0, r: -5 },
  { q: -1, r: -4 },
  { q: 1, r: -5 },
  { q: 0, r: 5 },
  { q: 1, r: 5 },
];
const viewport = { width: 720, height: 320 };
const viewBox = buildMapViewBox(9);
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
it('keeps an explicit camera heading through reframing', () => {
  const fit = fitBoardCamera(
    { ...landscape, layers: { ...layers, isometricRotationStep: 3 } },
    'fixed',
  )!;
  expect(fit.rotation).toBe(3);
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
// @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
it.each([1, 5] as const)(
  'slides a minimum-zoom draft clear of the dial at heading %i',
  (heading) => {
    const size = { width: 740, height: 360 };
    const box = buildMapViewBox(4);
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
