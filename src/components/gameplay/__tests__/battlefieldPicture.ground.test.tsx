import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

import { frameOf } from '../battlefieldPicture.geometry';
import { StillGround } from '../battlefieldPicture.ground';
import { type IPictureHex } from '../battlefieldPicture.model';

const hex = (q: number, fill: string, ice: object = {}) =>
  ({ q, r: 0, fill, ...ice }) as unknown as IPictureHex;
const drawTurned = (turn: number, ...hexes: IPictureHex[]) =>
  render(
    <svg>
      <StillGround placed={frameOf(hexes, turn).placed} turn={turn} />
    </svg>,
  ).container;
const draw = (...hexes: IPictureHex[]) => drawTurned(0, ...hexes);
const shapes = (of: string | null) => of?.match(/M/g)?.length ?? 0;

it('puts the hexes of one fill into one shape', () => {
  const drawn = draw(hex(0, 'red'), hex(1, 'blue'), hex(2, 'red'));
  expect(
    Array.from(drawn.querySelectorAll('path'), (path) => [
      path.getAttribute('fill'),
      shapes(path.getAttribute('d')),
    ]),
  ).toEqual([
    ['red', 2],
    ['blue', 1],
  ]);
});

it('draws the water under ice over water, and under no other ground', () => {
  draw(hex(0, 'white', { frozen: true, depth: 1 }), hex(1, 'white'));
  expect(shapes(screen.getByTestId('ice-water').getAttribute('d'))).toBe(1);
  cleanup();
  draw(hex(0, 'white', { frozen: true }), hex(1, 'blue', { depth: 1 }));
  expect(screen.queryByTestId('ice-water')).toBeNull();
});

/** The corners of the first shape drawn with `fill`. */
const cornersOf = (drawn: HTMLElement, selector: string) =>
  drawn
    .querySelector(selector)!
    .getAttribute('d')!
    .slice(1, -1)
    .split(' ')
    .map((point) => point.split(',').map(Number) as [number, number]);

it.each([
  [0, 2],
  [1, 2],
  [5.5, 1],
])('turned %d times, a hex ends below in %d corners', (turn, count) => {
  const ice = { frozen: true, depth: 1 };
  const drawn = drawTurned(turn, hex(0, 'white', ice));
  const whole = cornersOf(drawn, 'path');
  const water = cornersOf(drawn, '[data-testid="ice-water"]');
  const ys = whole.map(([, y]) => y);
  const bottom = Math.max(...ys);
  expect(ys.filter((y) => bottom - y < 0.01)).toHaveLength(count);
  // The water fills the lower third and ends where the hex ends.
  const top = Math.min(...water.map(([, y]) => y));
  expect(Math.max(...water.map(([, y]) => y))).toBe(bottom);
  expect((bottom - top) / (bottom - Math.min(...ys))).toBeCloseTo(1 / 3, 2);
  for (const [x, y] of water) if (y > top) expect(whole).toContainEqual([x, y]);
});
