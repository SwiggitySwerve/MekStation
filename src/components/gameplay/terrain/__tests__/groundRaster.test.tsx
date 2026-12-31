/** @spec docs/features/playing-a-battle.md */
import { act, render } from '@testing-library/react';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { logger } from '@/utils/logger';

import type { GroundPatterns as Patterns } from '../GroundPatterns';

const PNG = 'data:image/png;base64,';
const SVG = 'data:image/svg+xml,';

/** Images wait here until a test lets the browser finish loading them. */
let pending: HTMLImageElement[] = [];
let drawn: string[] = [];
let sizes: string[] = [];

const waiting = (type: string) =>
  pending.filter(({ src }) => src.startsWith(type));

async function finish(images: readonly HTMLImageElement[], event = 'load') {
  pending = pending.filter((image) => !images.includes(image));
  await act(async () => {
    for (const image of images) image.dispatchEvent(new Event(event));
  });
}

/** A fresh page: the shared cache lives as long as the module. */
function openPage(): typeof Patterns {
  let fresh!: typeof Patterns;
  jest.isolateModules(() => {
    // The page keeps the test's own React, so its hooks share one renderer.
    jest.doMock('react', () => React);
    fresh = jest.requireActual('../GroundPatterns').GroundPatterns;
  });
  return fresh;
}

const board = (Ground: typeof Patterns) => (
  <svg>
    <defs>
      <Ground />
    </defs>
  </svg>
);

const patternsOf = (container: Element) =>
  Array.from(container.querySelectorAll('pattern'));

const sourceOf = (image: HTMLImageElement) =>
  new DOMParser().parseFromString(
    decodeURIComponent(image.src.slice(SVG.length)),
    'image/svg+xml',
  ).documentElement;

beforeEach(() => {
  pending = [];
  drawn = [];
  sizes = [];
  Object.assign(globalThis, { ImageData: class {} });
  jest
    .spyOn(HTMLImageElement.prototype, 'src', 'set')
    .mockImplementation(function (this: HTMLImageElement, value: string) {
      this.setAttribute('src', value);
      pending.push(this);
    });
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: () => {
      drawn.pop();
    },
    drawImage: (image: HTMLImageElement) => {
      drawn.push(sourceOf(image).querySelector('pattern')!.id);
    },
  } as unknown as null);
  jest
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockImplementation(function (this: HTMLCanvasElement) {
      sizes.push(`${this.width}x${this.height}`);
      return `${PNG}${drawn.join('+')}`;
    });
});

afterEach(() => {
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, 'ImageData');
});

describe('ground plate images', () => {
  it('keeps the drawn plates until every image is loaded, then swaps once', async () => {
    const { container } = render(board(openPage()));
    const patterns = patternsOf(container);
    expect(patterns).toHaveLength(15);
    const marks = patterns.map((pattern) => pattern.innerHTML);
    const unchanged = () =>
      expect(patterns.map((pattern) => pattern.innerHTML)).toEqual(marks);

    expect(waiting(SVG)).toHaveLength(15);
    await finish(waiting(SVG));
    unchanged();
    const [last, ...others] = waiting(PNG);
    expect(others).toHaveLength(14);
    await finish(others);
    unchanged();
    await finish([last]);

    expect(patternsOf(container)).toEqual(patterns);
    for (const pattern of patterns) {
      expect(pattern.querySelector('path')).toBeNull();
      expect(pattern.children).toHaveLength(1);
      // Each plate shows its own drawing, not another one left on the canvas.
      expect(pattern.firstElementChild).toHaveAttribute(
        'href',
        `${PNG}${pattern.id}`,
      );
      // A tile painted before its image is decoded would blink.
      expect(pattern.firstElementChild).toHaveAttribute('decoding', 'sync');
    }
  });

  it('copies the exact marks, upright, and lets the pattern turn them', async () => {
    const { container } = render(board(openPage()));
    const marks = new Map(
      patternsOf(container).map((pattern) => [
        pattern.id,
        Array.from(pattern.querySelectorAll('path'), (path) =>
          path.getAttribute('d'),
        ),
      ]),
    );
    expect(waiting(SVG)).toHaveLength(15);
    for (const image of waiting(SVG)) {
      const tile = sourceOf(image).querySelector('pattern')!;
      expect(tile.getAttribute('patternTransform')).toBeNull();
      expect(
        Array.from(tile.querySelectorAll('path'), (p) => p.getAttribute('d')),
      ).toEqual(marks.get(tile.id));
    }
    await finish(waiting(SVG));
    await finish(waiting(PNG));
    expect(container.querySelector('#ground-field')).toHaveAttribute(
      'patternTransform',
      'rotate(-28)',
    );
  });

  it('carries the repeat past every side, at a small fixed size', async () => {
    const { container } = render(board(openPage()));
    const [source] = waiting(SVG).map(sourceOf);
    const cover = source.querySelector('rect')!;
    const id = source.querySelector('pattern')!.id;
    expect(cover.getAttribute('fill')).toBe(`url(#${id})`);
    await finish(waiting(SVG));
    await finish(waiting(PNG));

    const pattern = patternsOf(container)[0];
    const image = pattern.querySelector('image')!;
    const box = (element: Element) =>
      ['x', 'y', 'width', 'height'].map((name) =>
        Number(element.getAttribute(name)),
      );
    const [x, y, width, height] = box(image);
    expect(box(cover)).toEqual([x, y, width, height]);
    expect(source.getAttribute('viewBox')).toBe(`${x} ${y} ${width} ${height}`);
    // Filtering at the edge of a tile must find the next one, not a blank.
    expect(x).toBeLessThan(0);
    expect(y).toBeLessThan(0);
    expect(x + width).toBeGreaterThan(Number(pattern.getAttribute('width')));
    expect(y + height).toBeGreaterThan(Number(pattern.getAttribute('height')));

    const [size, ...rest] = Array.from(new Set(sizes));
    expect(rest).toHaveLength(0);
    const [w, h] = size.split('x').map(Number);
    const density = w / width;
    expect(density).toBeGreaterThanOrEqual(2);
    expect(density).toBeLessThanOrEqual(3);
    // Whole pixels at the border of the repeat keep the seam sharp.
    expect(Number.isInteger(-x * density)).toBe(true);
    expect(h / height).toBe(density);
    expect(source.getAttribute('width')).toBe(String(w));
    expect(source.getAttribute('height')).toBe(String(h));
  });

  it('paints once for every board on the page and for later visits', async () => {
    const Ground = openPage();
    const first = render(board(Ground));
    const second = render(board(Ground));
    expect(waiting(SVG)).toHaveLength(15);
    await finish(waiting(SVG));
    await finish(waiting(PNG));
    expect(first.container.innerHTML).toBe(second.container.innerHTML);
    expect(first.container.querySelector('path')).toBeNull();
    first.unmount();
    second.unmount();

    const later = render(board(Ground));
    expect(later.container.querySelector('path')).toBeNull();
    expect(later.container.querySelectorAll('image')).toHaveLength(15);
    expect(pending).toHaveLength(0);
    expect(sizes).toHaveLength(15);
  });

  it('finishes for the next board when the first closes early', async () => {
    const Ground = openPage();
    render(board(Ground)).unmount();
    const { container } = render(board(Ground));
    await finish(waiting(SVG));
    await finish(waiting(PNG));
    expect(container.querySelectorAll('image')).toHaveLength(15);
  });

  it.each([
    ['an image fails', () => finish(waiting(SVG).slice(0, 1), 'error')],
    [
      'the canvas is locked',
      () => {
        jest
          .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
          .mockImplementation(() => {
            throw new Error('tainted');
          });
        return finish(waiting(SVG));
      },
    ],
    [
      'the canvas is empty',
      () => {
        jest
          .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
          .mockReturnValue('data:,');
        return finish(waiting(SVG));
      },
    ],
  ])('stays with the drawn plates when %s', async (_, fail) => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const Ground = openPage();
    const { container } = render(board(Ground));
    const marks = container.innerHTML;
    await fail();
    await finish(waiting(SVG));
    await finish(waiting(PNG));
    expect(container.innerHTML).toBe(marks);
    render(board(Ground));
    expect(pending).toHaveLength(0);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('gives static exports the drawn plates, even after a board has loaded', async () => {
    const Ground = openPage();
    const before = renderToStaticMarkup(board(Ground));
    expect(before).toContain('<path');
    render(board(Ground));
    await finish(waiting(SVG));
    await finish(waiting(PNG));
    expect(renderToStaticMarkup(board(Ground))).toBe(before);
  });

  it('draws nothing extra where there is no canvas', () => {
    Reflect.deleteProperty(globalThis, 'ImageData');
    const { container } = render(board(openPage()));
    expect(pending).toHaveLength(0);
    expect(container.querySelectorAll('pattern > image')).toHaveLength(0);
  });
});
