import { screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { hexToPixel } from '@/constants/hexMap';

import type { IBattleSurface } from '../../compactBattle/BattleSurface';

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

/**
 * Spy that gives the sizer svg a box from the first mount, carrying the
 * camera layer's preview transform. `box` is read on every call.
 */
export function stubSizerFromMount(
  box: () => { readonly width: number; readonly height: number },
): void {
  const real = SVGElement.prototype.getBoundingClientRect;
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: SVGElement) {
      if (this.getAttribute('data-testid') !== 'map-viewport-sizer') {
        return real.call(this);
      }
      const layer = this.parentElement as HTMLElement;
      const { x, y, scale } = parseLayerTransform(layer.style.transform);
      const width = box().width * scale;
      const height = box().height * scale;
      return {
        left: x,
        top: y,
        x,
        y,
        width,
        height,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    });
}

/** A detached sizer svg of a fixed size, for hooks mounted without a map. */
export function sizedSvg(width: number, height: number): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
  return svg;
}

/** Where a top-down viewBox, letterboxed into the viewport, draws a unit. */
export function screenCentre(
  viewBox: string,
  t: IUnitToken,
  viewport: { readonly width: number; readonly height: number },
): { x: number; y: number } {
  const [vx, vy, vw, vh] = viewBox.split(' ').map(Number);
  const s = Math.min(viewport.width / vw, viewport.height / vh);
  const world = hexToPixel(t.position.q, t.position.r);
  return {
    x: (world.x - vx) * s + (viewport.width - vw * s) / 2,
    y: (world.y - vy) * s + (viewport.height - vh * s) / 2,
  };
}

/** Whether the point lies in the box, edges included. */
export function inside(
  p: { readonly x: number; readonly y: number },
  r: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): boolean {
  return (
    p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
  );
}

export const DESKTOP_SURFACE: IBattleSurface = {
  desktop: true,
  panel: null,
  hud: null,
  map: null,
  facing: null,
  menu: null,
  commit: null,
  inspect: () => undefined,
  activeId: null,
  focusedId: null,
  movementActor: null,
  canFocus: () => false,
  focusUnit: () => undefined,
};
