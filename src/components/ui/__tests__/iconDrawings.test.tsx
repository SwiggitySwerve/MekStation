/** @jest-environment node */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';

import { iconGlyphs } from '../iconGlyphs';

/** Pixels per drawing unit, units of air around the 24-unit box, columns. */
const SCALE = 4;
const AIR = 4;
const COLUMNS = 16;
const CELL = (24 + 2 * AIR) * SCALE;

it('keeps every drawing with its strokes inside its box, so nothing is cut off', async () => {
  const glyphs = Object.entries(iconGlyphs);
  const width = COLUMNS * CELL;
  const height = Math.ceil(glyphs.length / COLUMNS) * CELL;
  const at = (index: number) => [
    (index % COLUMNS) * CELL,
    Math.floor(index / COLUMNS) * CELL,
  ];
  const sheet = glyphs
    .map(([, glyph], index) => {
      const [x, y] = at(index);
      return `<svg x="${x}" y="${y}" width="${CELL}" height="${CELL}" viewBox="${-AIR} ${-AIR} ${24 + 2 * AIR} ${24 + 2 * AIR}">${renderToStaticMarkup(<>{glyph}</>).replaceAll('var(--surface-base)', 'none')}</svg>`;
    })
    .join('');
  const pixels = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" fill="none" stroke="#fff" color="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${sheet}</svg>`,
    ),
  )
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer();
  const inked = (index: number, inside: boolean) => {
    const [left, top] = at(index);
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const within =
          Math.min(x, y) >= AIR * SCALE && Math.max(x, y) < (AIR + 24) * SCALE;
        if (within === inside && pixels[(top + y) * width + left + x] > 100)
          return true;
      }
    return false;
  };
  const names = (test: (index: number) => boolean) =>
    glyphs.filter((_, index) => test(index)).map(([name]) => name);
  // Without ink the check above would prove nothing.
  expect(names((index) => !inked(index, true))).toEqual([]);
  expect(names((index) => inked(index, false))).toEqual([]);
});
