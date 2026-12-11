/**
 * Conventional Infantry family — notes block.
 *
 * MegaMekLab `PrintInfantry` writes its notes as multi-line text inside the
 * template's `notes` rectangle. The infantry sheet uses it to name a weapon
 * the resolver could not resolve, since the canonical sheet has no weapon row.
 */

import { INFANTRY_TEMPLATE_IDS } from '../templateElementIds';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_SIZE = 5.5;
const LINE_HEIGHT = 6.5;
/** About what fits across the 110-unit notes box at `FONT_SIZE`. */
const CHARS_PER_LINE = 36;

function wrap(text: string): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > CHARS_PER_LINE) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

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
  const x = Number(box.getAttribute('x') ?? 0) + 1;
  const y = Number(box.getAttribute('y') ?? 0);
  const text = doc.createElementNS(SVG_NS, 'text');
  text.setAttribute('font-family', 'Eurostile');
  text.setAttribute('font-size', String(FONT_SIZE));
  text.setAttribute('fill', '#000000');
  const lines = wrap(notes.join(' '));
  lines.forEach((line, index) => {
    const tspan = doc.createElementNS(SVG_NS, 'tspan');
    tspan.setAttribute('x', String(x));
    tspan.setAttribute('y', String(y + LINE_HEIGHT * (index + 1)));
    // Keep the joining space so the block's text reads as the notes.
    tspan.textContent = index < lines.length - 1 ? `${line} ` : line;
    text.appendChild(tspan);
  });
  box.parentNode.appendChild(text);
}
