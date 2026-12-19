/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import sharp from 'sharp';

import { silhouetteTrace } from '../silhouetteTrace';

const masks = [
  { name: 'transparent', rows: ['...', '...'], count: 0 },
  { name: 'solid rectangle', rows: ['####', '####', '####'], count: 1 },
  { name: 'one pixel', rows: ['#'], count: 1 },
  {
    name: 'hollow ring with an island',
    rows: ['#####', '#...#', '#.#.#', '#...#', '#####'],
    count: 3,
  },
  { name: 'diagonal contact', rows: ['#.', '.#'], count: 2 },
  { name: 'opposite contact', rows: ['.#', '#.'], count: 2 },
  { name: 'comb', rows: ['#.#.#', '#####', '#.#.#'], count: 1 },
  {
    name: 'holes meeting at a corner',
    rows: ['####', '#.##', '##.#', '####'],
    count: 2,
  },
  {
    name: 'isolated diagonal cells',
    rows: ['#.#.', '.#.#', '#.#.', '.#.#'],
    count: 8,
  },
];
it.each(masks)(
  'traces only boundary segments around $name and preserves the hit mask',
  async ({ rows, count }) => {
    const width = rows[0].length,
      height = rows.length;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const expected = [...rows.join('')].map((value, index) => {
      rgba[4 * index + 3] = value === '#' ? 255 : 254;
      return value === '#';
    });
    for (const density of [2, 3, 5]) {
      const x = -6.25,
        y = 3.671;
      const d = silhouetteTrace({ width, height, x, y, density, rgba });
      expect(d.match(/M/g)?.length ?? 0).toBe(count);
      expect(d.match(/Z/g)?.length ?? 0).toBe(count);
      for (const rule of ['nonzero', 'evenodd']) {
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          width +
          '" height="' +
          height +
          '" viewBox="' +
          [x, y, width / density, height / density].join(' ') +
          '" shape-rendering="crispEdges"><path d="' +
          d +
          '" fill-rule="' +
          rule +
          '"/></svg>';
        const pixels = await sharp(Buffer.from(svg))
          .ensureAlpha()
          .raw()
          .toBuffer();
        expect(expected.map((_, i) => pixels[i * 4 + 3] >= 128)).toEqual(
          expected,
        );
      }
    }
  },
);
