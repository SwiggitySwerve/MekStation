import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

import {
  SVG_TEMPLATES,
  SVG_TEMPLATES_A4,
} from '@/services/printing/recordsheet/constants';
import { drawBipedPips } from '@/services/printing/svgRecordSheetRenderer/bipedPips';
import { layoutPipsInGroup } from '@/services/printing/svgRecordSheetRenderer/pipEngine';
import { parseSVGTemplate } from '@/services/printing/svgRecordSheetRenderer/template';
import { getMaxArmorForLocation } from '@/utils/construction/armorCalculations/limits';
import { logger } from '@/utils/logger';

/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * Pinned artwork mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985
 * templates_us/mek_biped_default.svg:2901-2938,3244-3707,6041-6200 and
 * templates_iso/mek_biped_default.svg:2903-2956,3264-3727,6050-6209.
 */
import { recordSheetAssets } from './recordSheetAssets';

const assets = recordSheetAssets;
function template(file: string) {
  const svg = fs.readFileSync(
    path.join(assets!, file.replace('/record-sheets/', '')),
    'utf8',
  );
  return parseSVGTemplate(svg, file);
}

const coordinates = (group: Element) =>
  Array.from(group.children)
    .filter((node) => node.localName === 'circle')
    .map((c) =>
      ['cx', 'cy', 'r', 'stroke-width'].map((k) => Number(c.getAttribute(k))),
    );
function rowCounts(points: number[][]) {
  const rows = new Map<number, number>();
  for (const [, y] of points) rows.set(y, (rows.get(y) ?? 0) + 1);
  return [...rows.values()];
}

function expectEqualSteps(values: number[]) {
  const step = values[1] - values[0];
  expect(step).toBeGreaterThan(0);
  for (let i = 2; i < values.length; i++)
    expect(values[i] - values[i - 1]).toBeCloseTo(step, 6);
}

function expectSeparateRims(points: number[][], id: string, minGap = 0) {
  for (const [i, [x, y, r, w]] of points.entries())
    for (let j = 0; j < i; j++) {
      const [a, b, s, t] = points[j];
      const gap = Math.hypot(x - a, y - b) - r - s - (w + t) / 2;
      if (gap < minGap - 1e-6)
        throw Error(`${id} has a rim gap of ${gap} at ${points.length} points`);
    }
}

afterEach(() => jest.restoreAllMocks());

test('the whole ink disk clears a head overhanging the torso, including the printed stroke', () => {
  const { svgDoc } = parseSVGTemplate(
    `<svg xmlns="http://www.w3.org/2000/svg">
    <g id="armor_diagram_biped">
      <g><path id="armorCT" d="M0 0H40V20H0Z"/></g><g><path stroke-width="1"/></g>
      <g transform="translate(0, -2)"><path id="armorHD" d="M0 0H40V6H0Z"/></g><g><path stroke-width="1"/></g>
      <g id="armorPipsCT"><rect width="40" height="20"/></g>
    </g>
  </svg>`,
    'overhang',
  );
  const region = svgDoc.getElementById('armorPipsCT')!;
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  const control = region.cloneNode(true) as Element;
  layoutPipsInGroup(svgDoc, control, 8);
  drawBipedPips(svgDoc, 'armor', region.id, 8);
  const points = coordinates(region);
  expect(points).toHaveLength(8);
  expect(rowCounts(points)).toEqual(rowCounts(coordinates(control)));
  for (const [x, y, r, stroke] of points) {
    const radius = r + stroke / 2;
    expect(y - radius).toBeGreaterThan(4.5);
    expect(y + radius).toBeLessThan(19.5);
    expect(x - radius).toBeGreaterThan(0.5);
    expect(x + radius).toBeLessThan(39.5);
  }
  expect(warn).not.toHaveBeenCalled();
});

test.each([-1, 2.5, NaN])(
  'rejects an invalid %s point count before drawing',
  (count) => {
    const { svgDoc } = parseSVGTemplate(
      '<svg xmlns="http://www.w3.org/2000/svg"><g id="isPipsLA"><rect width="25" height="15"/></g></svg>',
      'invalid-count',
    );
    expect(() => drawBipedPips(svgDoc, 'structure', 'isPipsLA', count)).toThrow(
      /structure.*isPipsLA.*whole number/i,
    );
    expect(svgDoc.querySelector('circle')).toBeNull();
  },
);

test('an overfilled draft warns and keeps the original layout instead of dropping points', () => {
  const { svgDoc } = parseSVGTemplate(
    '<svg xmlns="http://www.w3.org/2000/svg"><g id="armorPipsCT"><rect width="5" height="5"/></g></svg>',
    'overfilled',
  );
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  const region = svgDoc.getElementById('armorPipsCT')!;
  const control = region.cloneNode(true) as Element;
  layoutPipsInGroup(svgDoc, control, 35);
  drawBipedPips(svgDoc, 'armor', region.id, 35);
  expect(coordinates(region)).toEqual(coordinates(control));
  expect(coordinates(region)).toHaveLength(35);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('armorPipsCT'));
});

// Render the real outline and the full proposed disks independently. This exercises SVG
// paint order, mirrored ancestor transforms and stroke widths without using the layout math.
function raster(svg: string) {
  return sharp(Buffer.from(svg))
    .flatten({ background: '#fff' })
    .greyscale()
    .raw()
    .toBuffer();
}
function mask(group: Element) {
  const transforms = [];
  for (let e: Element | null = group; e; e = e.parentElement) {
    if (e.hasAttribute('transform'))
      transforms.unshift(e.getAttribute('transform'));
  }
  const disks = coordinates(group).map(
    ([x, y, r, stroke]) =>
      `<circle cx="${x}" cy="${y}" r="${r + stroke / 2 + 0.25}"/>`,
  );
  return `<g transform="${transforms.join(' ')}">${disks.join('')}</g>`;
}

(assets ? describe : describe.skip)('default biped template geometry', () => {
  describe.each([SVG_TEMPLATES.biped, SVG_TEMPLATES_A4.biped])(
    '%s limb armor',
    (file) => {
      function mirrored(part: 'L' | 'A', count: number) {
        const { svgDoc: doc } = template(file);
        const [left, right] = ['L', 'R'].map((side) => {
          const g = doc.getElementById('armorPips' + side + part)!;
          drawBipedPips(doc, 'armor', g.id, count);
          return coordinates(g);
        });
        expect(right).toEqual(left);
        expect(left).toHaveLength(count);
        const ys = [...new Set(left.map(([, y]) => y))];
        expectEqualSteps(ys);
        return { points: left, ys };
      }

      test.each(['LA', 'LL'])(
        '%s keeps distinct writable rings through the 200 t limit without falling back',
        (part) => {
          const { svgDoc: doc } = template(file);
          const group = doc.getElementById('armorPips' + part)!;
          const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
          const limit = getMaxArmorForLocation(200, part);
          expect(limit).toBeGreaterThan(0);
          for (let count = 0; count <= limit; count++) {
            drawBipedPips(doc, 'armor', group.id, count);
            const points = coordinates(group);
            expect(points).toHaveLength(count);
            expect(points.every(([, , r, w]) => 2 * r - w >= 2 * w)).toBe(true);
            expectSeparateRims(points, group.id);
            group.querySelectorAll('circle').forEach((mark) => mark.remove());
          }
          expect(warn).not.toHaveBeenCalled();
        },
      );

      // At 220 the outline limits the ring size. At 240 the pen allowance
      // between diagonal neighbors is the limiting factor.
      test.each([220, 240])(
        'even a crowded %i-point draft arm can fit without touching rims',
        (count) => {
          const { svgDoc: doc } = template(file);
          const group = doc.getElementById('armorPipsLA')!;
          const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
          drawBipedPips(doc, 'armor', group.id, count);
          const points = coordinates(group);
          expect(points).toHaveLength(count);
          // Leave at least half a pen width of clear paper between marks.
          expectSeparateRims(points, group.id, points[0][3] / 2);
          expect(warn).not.toHaveBeenCalled();
        },
      );

      test.each([
        [41, 3],
        [42, 3],
        [80, 4],
        [84, 4],
      ])(
        '%i leg marks follow %i straight staggered columns through the calf',
        (count, width) => {
          const { points } = mirrored('L', count);
          const xs = [...new Set(points.map(([x]) => x))].sort((a, b) => a - b);
          expect(xs).toHaveLength(width);
          expectEqualSteps(xs);
          const columns = xs.map((x) =>
            points.filter(([cx]) => cx === x).map(([, cy]) => cy),
          );
          for (const column of columns) {
            expectEqualSteps(column);
            expect(column.length).toBeGreaterThanOrEqual(
              Math.floor(count / width),
            );
          }
          const pitch = columns[0][1] - columns[0][0];
          for (let i = 1; i < columns.length; i++)
            expect(Math.abs(columns[i][0] - columns[i - 1][0])).toBeCloseTo(
              pitch / 2,
              6,
            );
        },
      );

      test.each([
        [15, 3],
        [16, 3],
        [17, 3],
        [29, 4],
        [34, 4],
        [35, 4],
        [50, 5],
        [55, 5],
        [57, 5],
        [58, 5],
        [60, 5],
        [61, 5],
        [62, 5],
        [65, 5],
        [66, 5],
      ])(
        '%i arm marks keep one diamond lattice across %i columns through the elbow',
        (count, width) => {
          const { points: rings, ys } = mirrored('A', count);
          // Stepping from the first ring or starting on a trimmed corner
          // can yield the same column a few floating-point bits apart.
          const points = rings.map(([x, y]) => [Number(x.toFixed(9)), y]);
          const xs = [...new Set(points.map(([x]) => x))].sort((a, b) => a - b);
          expect(xs).toHaveLength(width);
          expectEqualSteps(xs);
          const slope = (ys[1] - ys[0]) / (xs[1] - xs[0]);
          expect(slope).toBeGreaterThan(0.9);
          expect(slope).toBeLessThan(1.15);
          const rows = ys.map((y) =>
            points.filter(([, cy]) => cy === y).map(([x]) => xs.indexOf(x)),
          );
          // Only the end rows can be partial. The intervening rows alternate
          // between the two halves of the grid even at the elbow.
          const phase = rows[0][0] % 2;
          for (const [i, row] of rows.entries()) {
            const full = xs
              .map((_, j) => j)
              .filter((j) => (i + j) % 2 === phase);
            if (width > 3 && count !== 62 && (i === 0 || i === rows.length - 1))
              expect(full).toEqual(expect.arrayContaining(row));
            else expect(row).toEqual(full);
          }
          const lengths = xs.map(
            (x) => points.filter(([cx]) => cx === x).length,
          );
          if (count === 29) {
            // Only one spare position. Keep the extra mark on an inner track.
            expect(lengths).toEqual([7, 7, 8, 7]);
          }
          if (width === 5 && count % width === 0) {
            expect(lengths).toEqual(Array(width).fill(count / width));
            expect(rows[0]).toEqual([3]);
            expect(rows[rows.length - 1]).toEqual([1]);
          }
          if (count === 34 || count === 61) {
            // Each end loses one opposite corner, keeping the outline balanced.
            const start = rows[0];
            const end = rows[rows.length - 1];
            expect(start).toHaveLength(count === 34 ? 1 : 2);
            expect(end).toEqual(start.map((x) => width - 1 - x).reverse());
            expect(lengths).toEqual(
              count === 34 ? [8, 9, 9, 8] : [12, 12, 13, 12, 12],
            );
          }
        },
      );
    },
  );

  test.each([SVG_TEMPLATES.biped, SVG_TEMPLATES_A4.biped])(
    '%s keeps every fallback row inside the printed outlines',
    async (file) => {
      const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const { svgDoc: doc, svgRoot } = template(file);
      doc.querySelectorAll('text,image').forEach((e) => e.remove());
      // Both source drawings share this diagram crop. Eight pixels per point lets
      // the test distinguish a quarter-point clearance from a touching rim.
      svgRoot.setAttribute('viewBox', '330 0 250 600');
      svgRoot.setAttribute('width', '2000');
      svgRoot.setAttribute('height', '4800');
      const base = new XMLSerializer().serializeToString(doc);
      const masks = [];
      // Includes the Orca's 42-point structure, the alternate head and a dense
      // upper center torso where the head outline intrudes into the first row.
      for (const [suffix, n] of [
        ['armorPipsHD_SH', 12],
        ['armorPipsCT', 99],
        ['armorPipsLL', 41],
        ['armorPipsRL', 41],
        ['armorPipsLA', 34],
        ['armorPipsRA', 34],
        ['armorPipsLA', 29],
        ['armorPipsRA', 29],
        ['armorPipsLA', 60],
        ['armorPipsRA', 60],
        ['armorPipsLA', 61],
        ['armorPipsRA', 61],
        ['isPipsLT', 42],
        ['isPipsRT', 42],
        ['isPipsLA', 17],
        ['isPipsRA', 17],
        ['isPipsLL', 42],
        ['isPipsRL', 42],
      ] as const) {
        const g = doc.getElementById(suffix)!;
        g.querySelectorAll('circle').forEach((mark) => mark.remove());
        const original = g.cloneNode(true) as Element;
        layoutPipsInGroup(doc, original, n);
        drawBipedPips(
          doc,
          suffix.startsWith('is') ? 'structure' : 'armor',
          suffix,
          n,
        );
        const points = coordinates(g);
        expect(points).toHaveLength(n);
        expect(
          points.every(([, , r, stroke]) => 2 * r - stroke >= 2 * stroke),
        ).toBe(true);
        if (!/^armorPips[LR][LA]$/.test(suffix))
          expect(rowCounts(points)).toEqual(rowCounts(coordinates(original)));
        if (suffix.includes('PipsR'))
          expect(points).toEqual(
            coordinates(doc.getElementById(suffix.replace('PipsR', 'PipsL'))!),
          );
        masks.push(mask(g));
      }
      expect(warn).not.toHaveBeenCalled();
      const background = await raster(base);
      const dots = await raster(
        '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="4800" viewBox="330 0 250 600">' +
          masks.join('') +
          '</svg>',
      );
      expect(dots.length).toEqual(background.length);
      let ink = 0,
        overlap = 0;
      for (let i = 0; i < dots.length; i++)
        if (dots[i] < 128) {
          ink++;
          if (background[i] < 128) overlap++;
        }
      expect(ink).toBeGreaterThan(0);
      expect(overlap).toBe(0);
      for (const g of doc.querySelectorAll(
        'g[id^="isPips"],g[id^="armorPips"]',
      )) {
        expectSeparateRims(coordinates(g), g.id);
      }
    },
  );
});
