/**
 * Paint one ring using the center in the template's local coordinates.
 * MegaMekLab 62bf1936, PrintRecordSheet.java:116,1187-1195,1249-1250.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
export const DEFAULT_PIP_STROKE = 0.5;
export const FILL_WHITE = '#FFFFFF';

export function createPipMark(
  doc: Document,
  centerX: number,
  centerY: number,
  radius: number,
  fill: string,
  strokeWidth: number,
  className?: string,
): SVGCircleElement {
  const pip = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
  pip.setAttribute('cx', String(centerX));
  pip.setAttribute('cy', String(centerY));
  pip.setAttribute('r', String(radius));
  pip.setAttribute('fill', fill);
  pip.setAttribute('stroke', '#000000');
  pip.setAttribute('stroke-width', String(strokeWidth));
  if (className) pip.setAttribute('class', className);
  return pip;
}
