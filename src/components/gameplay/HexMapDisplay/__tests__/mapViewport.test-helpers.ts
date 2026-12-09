import { screen } from '@testing-library/react';

/**
 * jsdom lays nothing out. Give the map viewport (the sizer svg) a box
 * the way a browser reports it: the sizer sits at the camera layer's
 * top-left, so its client rect carries the layer's preview transform
 * (translate, then scale about that corner). `viewportRect()` in
 * useMapInteraction.gesturePreview.ts inverts exactly that, so a stub
 * that ignored the transform would hide a wrong inversion.
 */
export function stubMapViewport(width: number, height: number): void {
  const layer = screen.getByTestId('map-camera-layer');
  jest
    .spyOn(screen.getByTestId('map-viewport-sizer'), 'getBoundingClientRect')
    .mockImplementation(() => {
      const { x, y, scale } = parseLayerTransform(layer.style.transform);
      return {
        left: x,
        top: y,
        x,
        y,
        width: width * scale,
        height: height * scale,
        right: x + width * scale,
        bottom: y + height * scale,
        toJSON: () => ({}),
      } as DOMRect;
    });
}

/** The camera layer's preview transform; identity when none is drawn. */
export function parseLayerTransform(transform: string): {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
} {
  if (transform === '') return { x: 0, y: 0, scale: 1 };
  const match = /^translate\(([^p]+)px, ([^p]+)px\) scale\(([^)]+)\)$/.exec(
    transform,
  );
  if (!match) throw new Error(`unexpected layer transform: ${transform}`);
  return {
    x: Number(match[1]),
    y: Number(match[2]),
    scale: Number(match[3]),
  };
}
