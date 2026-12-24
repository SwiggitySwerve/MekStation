/**
 * Writes a unit's quirk lines into a free region of its record sheet: a heading
 * and one entry per line, wrapped to the region and shrunk until all of them
 * fit. MekStation's own layout; no upstream geometry is claimed.
 */
import { SVG_NS } from './constants';
import { wrapMultilineText } from './multilineText';

const FONT_FAMILY = 'Eurostile';
const START_FONT_SIZE = 6.76;
const SHRINK_STEP = 0.25;
const LINE_SPACING = 1.2;
/** Height of the NOTES title tab that overlaps the top of a notes block. */
const NOTES_TITLE_HEIGHT = 14;
/** Clear space between a unit block, or an ability list, and the quirks. */
const GAP = 8;
/** Page height reserved below a short unit block that has no notes area. */
const BELOW_BLOCK_HEIGHT = 200;

interface IBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function rectBox(rect: Element): IBox {
  const read = (name: string): number => Number(rect.getAttribute(name) ?? 0);
  return {
    x: read('x'),
    y: read('y'),
    width: read('width'),
    height: read('height'),
  };
}

function writeQuirks(
  doc: Document,
  parent: Node,
  box: IBox,
  quirks: readonly string[],
): void {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Could not measure record-sheet quirk text');
  let fontSize = START_FONT_SIZE;
  const measure = (text: string): number => {
    context.font = `${fontSize}px ${FONT_FAMILY}`;
    return context.measureText(text).width;
  };
  const wrap = (): string[] =>
    ['Quirks', ...quirks].flatMap((entry) =>
      wrapMultilineText(entry, box.width, measure, true),
    );
  let lines = wrap();
  // The last baseline keeps a quarter line for descenders.
  while (
    fontSize > SHRINK_STEP &&
    (lines.length * LINE_SPACING + 0.25) * fontSize > box.height
  ) {
    fontSize -= SHRINK_STEP;
    lines = wrap();
  }

  const group = doc.createElementNS(SVG_NS, 'g');
  group.setAttribute('id', 'recordSheetQuirks');
  group.setAttribute('font-family', FONT_FAMILY);
  group.setAttribute('fill', '#000000');
  lines.forEach((line, index) => {
    const text = doc.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', String(box.x));
    text.setAttribute(
      'y',
      String(box.y + fontSize * LINE_SPACING * (index + 1)),
    );
    text.setAttribute('font-size', String(fontSize));
    if (index === 0) text.setAttribute('font-weight', 'bold');
    text.textContent = line;
    group.appendChild(text);
  });
  parent.appendChild(group);
}

/**
 * Vehicle, aerospace and capital sheets: inside the NOTES block, whose writable
 * area the template marks with its `fluffImage` rectangle.
 */
export function writeNotesBlockQuirks(
  doc: Document,
  quirks: readonly string[] | undefined,
): void {
  const area = doc.getElementById('fluffImage');
  if (!quirks?.length || !doc.getElementById('notes') || !area?.parentNode)
    return;
  const box = rectBox(area);
  writeQuirks(
    doc,
    area.parentNode,
    {
      x: box.x + 3,
      y: box.y + NOTES_TITLE_HEIGHT,
      width: box.width - 6,
      height: box.height - NOTES_TITLE_HEIGHT - 2,
    },
    quirks,
  );
}

/**
 * Unit blocks without a notes area (Battle Armor, ProtoMech): on the empty page
 * below the block, whose template size is `art`.
 */
export function writeQuirksBelowBlock(
  doc: Document,
  art: { readonly width: number; readonly height: number },
  quirks: readonly string[] | undefined,
): void {
  if (!quirks?.length) return;
  writeQuirks(
    doc,
    doc.documentElement,
    {
      x: 3,
      y: art.height + GAP,
      width: art.width - 6,
      height: BELOW_BLOCK_HEIGHT - GAP,
    },
    quirks,
  );
}

/** The vertical part of every `translate` from the element up to the root. */
function offsetY(element: Element | null): number {
  let total = 0;
  for (let node = element; node; node = node.parentElement) {
    const match = /translate\s*\(\s*[-\d.]+[\s,]+(-?[\d.]+)/.exec(
      node.getAttribute('transform') ?? '',
    );
    if (match) total += Number(match[1]);
  }
  return total;
}

/**
 * BattleMech sheets: in the fluff-art area under the warrior panel for the
 * sheet's number of crew seats (MekStation prints no art there), starting below
 * any ability list that reaches into it.
 */
export function writeMechQuirks(
  doc: Document,
  seats: number,
  quirks: readonly string[] | undefined,
): void {
  if (!quirks?.length) return;
  const id =
    ['fluffSinglePilot', 'fluffDualPilot', 'fluffTriplePilot'][seats - 1] ??
    'fluffSinglePilot';
  const area = doc.getElementById(id);
  if (!area?.parentElement) return;
  const box = rectBox(area);
  const origin = offsetY(area.parentElement);
  let top = box.y;
  for (const line of Array.from(doc.querySelectorAll('g.abilities text'))) {
    const baseline = Number(line.getAttribute('y')) + offsetY(line);
    top = Math.max(top, baseline - origin + GAP);
  }
  writeQuirks(
    doc,
    area.parentElement,
    { x: box.x, y: top, width: box.width, height: box.y + box.height - top },
    quirks,
  );
}
