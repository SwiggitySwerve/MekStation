import type { ICapitalRecordSheetData } from '@/services/printing/recordsheet/dataExtractors.capital';

import { ServiceError } from '@/services/core/errors';
import { selectCapitalTemplate } from '@/services/printing/recordsheet/dataExtractors.capital';
import { PaperSize } from '@/types/printing';

import { bindCapital } from './capital/bindings';
import {
  capitalInventory,
  inventoryPage,
  type InventoryLine,
} from './capital/inventory';
import { layoutPipsInGroup } from './pipEngine';
import { writeNotesBlockQuirks } from './quirks';
import {
  CANONICAL_TEMPLATE_MARKER,
  CANONICAL_TEMPLATE_MARKER_VALUE,
  paperDir,
} from './renderTemplated';
import { TemplateRecordSheetRenderer } from './templateRecordSheetRenderer';
export { bindCapital } from './capital/bindings';
export { capitalInventory } from './capital/inventory';

const SVG = 'http://www.w3.org/2000/svg';
const LINE_HEIGHT = 7;

/** One row of the inventory box: the first column, then its centred cells. */
function writeLine(
  doc: Document,
  group: Element,
  line: InventoryLine,
  box: { x: number; width: number },
  y: number,
): void {
  const columns = line.columns ?? [];
  const cells = [
    {
      x: box.x + 2,
      text: line.text,
      width: (columns.length ? columns[0]!.at - 0.065 : 1) * box.width - 4,
      middle: false,
    },
    // The location column is the wide one ("FLS/FRS").
    ...columns.map((cell, i) => ({
      x: box.x + cell.at * box.width,
      text: cell.text,
      width: (i === 0 ? 0.125 : 0.078) * box.width,
      middle: true,
    })),
  ];
  cells.forEach((cell, i) => {
    if (!cell.text) return;
    const text = doc.createElementNS(SVG, 'text');
    text.setAttribute('x', String(cell.x));
    text.setAttribute('y', String(y));
    text.setAttribute('font-size', line.small && i > 0 ? '4.5' : '6');
    text.setAttribute('font-family', 'Arial, sans-serif');
    text.setAttribute('fill', '#000');
    text.setAttribute('data-fit-width', String(cell.width));
    if (cell.middle) text.setAttribute('text-anchor', 'middle');
    if (line.bold && !(line.small && i > 0))
      text.setAttribute('font-weight', 'bold');
    if (i === 0 && line.sources?.length)
      text.setAttribute('data-source-index', line.sources.join(' '));
    text.textContent = cell.text;
    group.appendChild(text);
  });
}

/** Canonical front and reverse pages. Missing assets fail visibly; no fake sheet. */
export async function renderCapitalSheetPages(
  data: ICapitalRecordSheetData,
  paperSize = PaperSize.LETTER,
): Promise<string[]> {
  const key = selectCapitalTemplate(data);
  const lines = capitalInventory(data);
  const pages: string[] = [];
  let next = 0;
  do {
    const renderer = new TemplateRecordSheetRenderer();
    try {
      try {
        await renderer.loadTemplate(
          `/record-sheets/${paperDir(paperSize)}/${pages.length ? 'advaero_reverse' : key}.svg`,
          paperSize,
        );
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw new ServiceError(
          'The capital record-sheet template could not be loaded.',
          'ASSET_LOAD_ERROR',
          { cause: error },
        );
      }
      const region = renderer.document.getElementById('inventory');
      if (!region)
        throw new ServiceError(
          'The capital sheet cannot be drawn with this template.',
          'DIAGRAM_INVALID',
        );
      const x = Number(region.getAttribute('x')),
        y = Number(region.getAttribute('y')),
        height = Number(region.getAttribute('height')),
        width = Number(region.getAttribute('width'));
      const capacity = Math.floor((height - 8) / LINE_HEIGHT);
      if (!(capacity > 0 && width > 0))
        throw new ServiceError(
          'The capital sheet cannot be drawn with this template.',
          'DIAGRAM_INVALID',
        );
      const page = inventoryPage(lines, next, capacity);
      next = page.next;
      const group = renderer.document.createElementNS(SVG, 'g');
      group.setAttribute('data-capital-inventory', 'true');
      region.parentNode!.appendChild(group);
      page.rows.forEach((line, i) =>
        writeLine(
          renderer.document,
          group,
          line,
          { x, width },
          y + 8 + i * LINE_HEIGHT,
        ),
      );
      if (!pages.length)
        writeNotesBlockQuirks(renderer.document, data.header.quirks);
      const bindings = bindCapital(data);
      renderer.mount();
      await renderer.awaitFontsReady();
      // PrintDropship.java processImage: the second page is the reverse side.
      const suffix = ['', ' (REVERSE)'][pages.length] ?? ' (CONTINUED)';
      renderer.applyBindings({
        ...bindings.texts,
        title: `${bindings.texts.title}${suffix}`,
      });
      if (!pages.length)
        renderer.applyPips(bindings.pips, (doc, group, fill) =>
          layoutPipsInGroup(doc, group, fill.count, {
            className: fill.className,
          }),
        );
      renderer.root.setAttribute(
        CANONICAL_TEMPLATE_MARKER,
        CANONICAL_TEMPLATE_MARKER_VALUE,
      );
      renderer.root.setAttribute(
        'data-capital-template',
        pages.length ? 'advaero_reverse' : key,
      );
      pages.push(renderer.getSVGString());
    } finally {
      renderer.unmount();
    }
  } while (next < lines.length);
  return pages;
}
