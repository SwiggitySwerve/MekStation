/**
 * Stable hex path serialization.
 *
 * The hosted guided battle logged hydration mismatches on every terrain
 * base hex and printed inset edge: Node and the browser computed
 * `Math.cos`/`Math.sin` vertices that differed in the last bit (for
 * example `4.898587196589413e-15` against a neighbour), so server and
 * client `d` strings disagreed. Hex paths must serialize the same text
 * regardless of last-bit trig differences, without moving any vertex by
 * more than the serialization precision.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { render } from '@testing-library/react';
import React from 'react';

import { HEX_SIZE } from '@/constants/hexMap';

import { TerrainPrintEdge } from '../../terrain/TerrainArtLayer.layers';
import { formatSvgCoordinate, hexPath } from '../renderHelpers';

function withPerturbedTrig<T>(direction: 1 | -1, run: () => T): T {
  const cos = Math.cos;
  const sin = Math.sin;
  const nudge = (value: number): number =>
    value + direction * Math.max(Math.abs(value), 1) * Number.EPSILON * 4;
  const cosSpy = jest
    .spyOn(Math, 'cos')
    .mockImplementation((x: number) => nudge(cos(x)));
  const sinSpy = jest
    .spyOn(Math, 'sin')
    .mockImplementation((x: number) => nudge(sin(x)));
  try {
    return run();
  } finally {
    cosSpy.mockRestore();
    sinSpy.mockRestore();
  }
}

function pathNumbers(d: string): number[] {
  return (d.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(Number);
}

describe('hexPath serialization', () => {
  it('emits the same text when trig differs in the last bits', () => {
    const centres: Array<[number, number]> = [
      [-360, 0],
      [-360, -207.84609690826528],
      [-360, 69.28203230275507],
      [123.456, -98.765],
    ];
    for (const [x, y] of centres) {
      const plain = hexPath(x, y);
      expect(withPerturbedTrig(1, () => hexPath(x, y))).toBe(plain);
      expect(withPerturbedTrig(-1, () => hexPath(x, y))).toBe(plain);
    }
  });

  it('writes plain decimals with no exponent or negative zero', () => {
    const d = hexPath(-360, 0);
    expect(d).toBe(
      'M-320,0L-340,34.641L-380,34.641L-400,0L-380,-34.641L-340,-34.641Z',
    );
    expect(d).not.toMatch(/e[-+]?\d/i);
    expect(d).not.toMatch(/(^|[ML,])-0(?=[,LZ])/);
    expect(formatSvgCoordinate(-4.898587196589413e-15)).toBe('0');
    expect(formatSvgCoordinate(-34.64101615137754)).toBe('-34.641');
  });

  it('keeps every vertex within the serialization precision', () => {
    const x = -321.4;
    const y = 33.428580586079335;
    const numbers = pathNumbers(hexPath(x, y));
    expect(numbers).toHaveLength(12);
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i);
      expect(
        Math.abs(numbers[i * 2] - (x + HEX_SIZE * Math.cos(angle))),
      ).toBeLessThanOrEqual(0.0005);
      expect(
        Math.abs(numbers[i * 2 + 1] - (y + HEX_SIZE * Math.sin(angle))),
      ).toBeLessThanOrEqual(0.0005);
    }
  });

  it('serializes the printed inset edge through the same stable path', () => {
    const renderEdge = (): string => {
      const { container, unmount } = render(
        <svg>
          <TerrainPrintEdge x={-360} y={-207.84609690826528} />
        </svg>,
      );
      const d = container.querySelector('path')?.getAttribute('d') ?? '';
      unmount();
      return d;
    };
    const plain = renderEdge();
    expect(plain).toBe(hexPath(-360, -207.84609690826528, HEX_SIZE - 1.4));
    expect(withPerturbedTrig(1, renderEdge)).toBe(plain);
    expect(withPerturbedTrig(-1, renderEdge)).toBe(plain);
  });
});
