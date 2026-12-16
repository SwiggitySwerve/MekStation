/**
 * Measure changed labels and inventory cells on the mounted drawing. Template
 * metadata lives in the literal style attribute, outside the CSS vocabulary.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
function fieldWidth(field: Element): number {
  const style = field.getAttribute('style') ?? '';
  const width = /(?:^|;)\s*mml-field-width\s*:\s*([^;]+)/.exec(style)?.[1];
  return Number(width);
}

function measuredWidth(field: Element): number {
  const text = field as SVGTextElement;
  return text.getComputedTextLength?.() ?? 0;
}

/**
 * MegaMekLab 62bf1936, PrintRecordSheet.java:797-815 and
 * PrintProtoMek.java:111-146. Prefer a word break in a two-line name. Only
 * compress a run when it exceeds its guide. Preserve native, unbound text.
 */
export function fitTemplateText(
  root: SVGSVGElement,
  fields: readonly Element[],
  continuation?: readonly [string, Element],
): void {
  const targets = new Map<Element, number>();
  for (const field of fields) {
    const width = fieldWidth(field);
    if (!Number.isFinite(width) || width <= 0) continue;
    field.removeAttribute('textLength');
    field.removeAttribute('lengthAdjust');
    targets.set(field, width);
  }
  for (const cell of root.querySelectorAll('[data-fit-width]')) {
    const width = Number(cell.getAttribute('data-fit-width'));
    cell.removeAttribute('data-fit-width');
    if (Number.isFinite(width) && width > 0) targets.set(cell, width);
  }

  if (continuation) {
    const [id, second] = continuation;
    const first = fields.find((field) => field.id === id);
    const name = first?.textContent;
    const width = first && targets.get(first);
    if (first && name && width && measuredWidth(first) > width) {
      const space = name.indexOf(' ', Math.floor(name.length * 0.6));
      if (space > 0) {
        first.textContent = name.slice(0, space);
        second.textContent = name.slice(space + 1);
        const remaining = fieldWidth(second);
        if (remaining > 0 && Number.isFinite(remaining))
          targets.set(second, remaining);
      }
    }
  }

  // Read every length before changing any of them. Interleaving these forces
  // layout for every cell on large inventory sheets.
  const overflowing = [...targets].filter(
    ([field, width]) => measuredWidth(field) > width,
  );
  for (const [field, width] of overflowing) {
    field.setAttribute('textLength', String(width));
    field.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
}
