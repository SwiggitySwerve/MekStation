import { IRecordSheetEquipment } from '@/types/printing';

export const SVG_W = 612;
export const SVG_H = 792;
export const MARGIN = 18;
export const FONT = 'Eurostile, Arial, sans-serif';

export function esc(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderTitleBlock(
  fill: string,
  title: string,
  subtitle: string,
): string {
  return `
  <!-- Title block -->
  <rect x="${MARGIN}" y="${MARGIN}" width="${SVG_W - MARGIN * 2}" height="36" fill="${fill}" rx="3"/>
  <text x="${SVG_W / 2}" y="${MARGIN + 14}" font-family="${FONT}" font-size="13" font-weight="bold" fill="#fff" text-anchor="middle">${esc(title)}</text>
  <text x="${SVG_W / 2}" y="${MARGIN + 28}" font-family="${FONT}" font-size="8" fill="#ccc" text-anchor="middle">${subtitle}</text>`;
}

export function renderFooter(label: string): string {
  return `
  <text x="${SVG_W / 2}" y="${SVG_H - 6}" font-family="${FONT}" font-size="5.5" fill="#888" text-anchor="middle">${esc(label)}</text>`;
}

export function renderSvgDocument(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}">
  <rect width="${SVG_W}" height="${SVG_H}" fill="#fff"/>
  ${body}
</svg>`;
}

/**
 * Shared fallback table. Vehicle sheets insert two mounting summaries above
 * the column headings. Small units reserve more space below for crew.
 */
export function renderEquipmentSection(
  equipment: readonly IRecordSheetEquipment[],
  startY: number,
  layout: 'standard' | 'small' | 'suits',
  summary = '',
): string {
  const wide = layout === 'suits';
  const small = layout !== 'standard';
  const cols: EquipmentColumns = {
    qty: MARGIN + 2,
    name: MARGIN + 18,
    loc: MARGIN + 160,
    dmg: MARGIN + (wide ? 280 : small ? 200 : 195),
    sht: MARGIN + (wide ? 335 : small ? 240 : 230),
    med: MARGIN + (wide ? 365 : small ? 270 : 260),
    lng: MARGIN + (wide ? 395 : small ? 300 : 290),
  };
  const hdrY = startY + (summary ? 30 : 12);
  const maxRows = Math.floor((SVG_H - startY - (small ? 40 : 30)) / 9);
  return `
  <!-- Equipment -->
  <text x="${MARGIN}" y="${startY}" font-family="${FONT}" font-size="8" font-weight="bold" fill="#000">WEAPONS &amp; EQUIPMENT</text>
  <line x1="${MARGIN}" y1="${startY + 2}" x2="${SVG_W - MARGIN}" y2="${startY + 2}" stroke="#000" stroke-width="0.5"/>${summary}${renderEquipmentColumnHeaders(
    cols,
    hdrY,
    equipment.some((eq) => eq.attackValues),
  )}${renderEquipmentRows(equipment, cols, hdrY, maxRows)}`;
}

export type EquipmentColumns = {
  qty: number;
  name: number;
  loc: number;
  dmg: number;
  sht: number;
  med: number;
  lng: number;
};

function renderEquipmentColumnHeaders(
  cols: EquipmentColumns,
  hdrY: number,
  attackValues: boolean,
): string {
  // An aircraft prints attack values by range, not damage and ground ranges.
  const [first, second, third, fourth] = attackValues
    ? ['SRV', 'MRV', 'LRV', 'ERV']
    : ['Dmg', 'Sht', 'Med', 'Lng'];
  return `
  <text x="${cols.qty}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">Qty</text>
  <text x="${cols.name}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">Type</text>
  <text x="${cols.loc}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">Loc</text>
  <text x="${cols.dmg}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">${first}</text>
  <text x="${cols.sht}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">${second}</text>
  <text x="${cols.med}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">${third}</text>
  <text x="${cols.lng}" y="${hdrY}" font-family="${FONT}" font-size="6" font-weight="bold" fill="#000">${fourth}</text>`;
}

function renderEquipmentRows(
  equipment: readonly IRecordSheetEquipment[],
  cols: EquipmentColumns,
  hdrY: number,
  maxRows: number,
): string {
  return equipment
    .slice(0, maxRows)
    .map((eq, i) => renderEquipmentRow(eq, cols, hdrY + 10 + i * 9))
    .join('');
}

function renderEquipmentRow(
  eq: IRecordSheetEquipment,
  cols: EquipmentColumns,
  rowY: number,
): string {
  const name = eq.name.length > 22 ? eq.name.substring(0, 20) + '..' : eq.name;
  let out = `
  <text x="${cols.qty}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(eq.quantity)}</text>
  <text x="${cols.name}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(name)}</text>
  <text x="${cols.loc}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(eq.locationAbbr)}</text>`;

  if (eq.isWeapon) {
    const [first, second, third, fourth] = eq.attackValues ?? [
      eq.damage ?? '-',
      eq.short || '-',
      eq.medium || '-',
      eq.long || '-',
    ];
    out += `
  <text x="${cols.dmg}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(first ?? '')}</text>
  <text x="${cols.sht}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(second ?? '')}</text>
  <text x="${cols.med}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(third ?? '')}</text>
  <text x="${cols.lng}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#000">${esc(fourth ?? '')}</text>`;
  } else if (eq.isAmmo) {
    out += `<text x="${cols.dmg}" y="${rowY}" font-family="${FONT}" font-size="6" fill="#555">${eq.ammoCount !== undefined ? `(${esc(eq.ammoCount)} shots)` : '-'}</text>`;
  }

  return out;
}
