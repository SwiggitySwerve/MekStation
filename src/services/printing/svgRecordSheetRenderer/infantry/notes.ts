/**
 * Conventional Infantry family — notes block.
 *
 * MegaMekLab `PrintInfantry` writes its notes as multi-line text inside the
 * template's `notes` rectangle. The infantry sheet uses it to name a weapon
 * the resolver could not resolve, since the canonical sheet has no weapon row.
 *
 * Fitting follows pinned MegaMekLab 62bf193 `PrintInfantry.java:206-221`:
 * start at `FONT_SIZE_MEDIUM` (6.76) and drop 1 at a time, not below 5, while
 * the box height is under `(fontHeight + 1) * textWidth / boxWidth`; then wrap
 * on spaces (`wrapMultilineText`), one font height per line. Upstream lets an
 * unbroken word or a long note run out of the box. Here an overwide word
 * breaks (`breakWords`) and the font keeps shrinking until every line is
 * inside the box. The lines concatenate back to the full notes text.
 */

import { wrapMultilineText } from '../multilineText';
import { INFANTRY_TEMPLATE_IDS } from '../templateElementIds';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_FAMILY = 'Eurostile';
/** PrintRecordSheet.java:112 `FONT_SIZE_MEDIUM`. */
const START_FONT_SIZE = 6.76;
/** PrintInfantry.java:214-216: MegaMekLab shrinks to 5 and stops. */
const UPSTREAM_MIN_FONT_SIZE = 5;
/** Further shrink when the notes still leave the box at 5. */
const EXTRA_SHRINK_STEP = 0.25;
/** Glyphs stay off the box's stroke. */
const INSET = 1;

/**
 * Write `notes` into the template's notes block. A template without one
 * throws, so the caller falls back to the skeleton sheet, which prints the
 * notes in its weapon rows.
 */
export function writeInfantryNotes(
  doc: Document,
  notes: readonly string[],
): void {
  if (notes.length === 0) return;
  const box = doc.getElementById(INFANTRY_TEMPLATE_IDS.notes);
  if (!box?.parentNode) throw new Error('Infantry template has no notes block');
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Could not measure infantry notes text');

  const x = Number(box.getAttribute('x') ?? 0) + INSET;
  const y = Number(box.getAttribute('y') ?? 0);
  const width = Number(box.getAttribute('width') ?? 0) - 2 * INSET;
  const height = Number(box.getAttribute('height') ?? 0);
  const content = notes.join(' ');

  let fontSize = START_FONT_SIZE;
  const measure = (text: string): number => {
    context.font = `${fontSize}px ${FONT_FAMILY}`;
    return context.measureText(text).width;
  };
  const fontMetrics = () => {
    context.font = `${fontSize}px ${FONT_FAMILY}`;
    const metrics = context.measureText(content);
    return {
      ascent: metrics.fontBoundingBoxAscent,
      lineHeight:
        metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent,
    };
  };

  while (
    fontSize > UPSTREAM_MIN_FONT_SIZE &&
    height < ((fontMetrics().lineHeight + 1) * measure(content)) / width
  ) {
    fontSize = Math.max(UPSTREAM_MIN_FONT_SIZE, fontSize - 1);
  }
  let lines = wrapMultilineText(content, width, measure, true);
  while (
    fontSize > EXTRA_SHRINK_STEP &&
    lines.length * fontMetrics().lineHeight > height
  ) {
    fontSize -= EXTRA_SHRINK_STEP;
    lines = wrapMultilineText(content, width, measure, true);
  }

  const { ascent, lineHeight } = fontMetrics();
  const text = doc.createElementNS(SVG_NS, 'text');
  text.setAttribute('font-family', FONT_FAMILY);
  text.setAttribute('font-size', String(fontSize));
  text.setAttribute('fill', '#000000');
  lines.forEach((line, index) => {
    const tspan = doc.createElementNS(SVG_NS, 'tspan');
    tspan.setAttribute('x', String(x));
    tspan.setAttribute('y', String(y + ascent + lineHeight * index));
    tspan.textContent = line;
    text.appendChild(tspan);
  });
  box.parentNode.appendChild(text);
}
