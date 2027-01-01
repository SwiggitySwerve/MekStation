import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

import { frameOf } from '../battlefieldPicture.geometry';
import { StillGround } from '../battlefieldPicture.ground';
import { type IPictureHex } from '../battlefieldPicture.model';

const hex = (q: number, fill: string, ice: object = {}) =>
  ({ q, r: 0, fill, ...ice }) as unknown as IPictureHex;
const draw = (...hexes: IPictureHex[]) =>
  render(
    <svg>
      <StillGround placed={frameOf(hexes, 0).placed} />
    </svg>,
  ).container;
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
