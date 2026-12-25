/**
 * Equipment table rendering utilities
 * Renders the equipment/inventory table on the record sheet
 */

import { IRecordSheetEquipment } from '@/types/printing';

import { SVG_NS, ELEMENT_IDS } from './constants';

type EquipmentColumns = {
  qty: number;
  name: number;
  loc: number;
  heat: number;
  dmg: number;
  min: number;
  sht: number;
  med: number;
  lng: number;
};

/**
 * Render the equipment/inventory table
 */
export function renderEquipmentTable(
  svgDoc: Document,
  equipment: readonly IRecordSheetEquipment[],
  options: {
    readonly fitAll?: boolean;
    readonly suitAssignments?: boolean;
  } = {},
): void {
  const inventoryArea = svgDoc.getElementById(ELEMENT_IDS.INVENTORY);
  if (!inventoryArea) {
    if (options.fitAll && equipment.length)
      throw new Error(
        'Canonical record-sheet template has no inventory region.',
      );
    return;
  }

  const x = parseFloat(inventoryArea.getAttribute('x') || '3');
  const y = parseFloat(inventoryArea.getAttribute('y') || '87.5');
  const width = parseFloat(inventoryArea.getAttribute('width') || '216');
  const height = parseFloat(inventoryArea.getAttribute('height') || '185');

  const group = svgDoc.createElementNS(SVG_NS, 'g');
  group.setAttribute('id', 'equipment-rows');
  group.setAttribute(
    'style',
    'font-family: Eurostile, Arial, sans-serif; font-size: 7px;',
  );

  const rowHeight = options.fitAll
    ? Math.min(9, (height - 10) / Math.max(1, equipment.length))
    : 9;
  if (options.fitAll && (!(rowHeight > 0) || !(width > 0)))
    throw new Error('Canonical inventory region has invalid dimensions.');
  const headerY = y + (options.fitAll ? 7 : 10);
  const startY = options.fitAll ? headerY + rowHeight : y + 22;
  const maxRows = Math.floor((height - 30) / rowHeight);

  // The small-unit panels are narrower than the original 216 pt table.
  // Use the actual guides on each paper (PrintEntity.java:249-258,779-784
  // at MegaMekLab 62bf1936), retaining the legacy mech column offsets.
  const unit = options.fitAll ? width / 216 : 1;
  const cols: EquipmentColumns = {
    qty: x + 2 * unit,
    name: x + (options.fitAll ? 15 : 12) * unit,
    loc: x + (options.suitAssignments ? 82 : 80) * unit,
    heat:
      x + (options.suitAssignments ? 126 : options.fitAll ? 103 : 95) * unit,
    dmg:
      x + (options.suitAssignments ? 137 : options.fitAll ? 116 : 108) * unit,
    min: x + 158 * unit,
    sht: x + 172 * unit,
    med: x + 186 * unit,
    lng: x + 200 * unit,
  };

  // An aircraft's rows show attack values by range in place of damage and
  // ground ranges.
  const attackValues = equipment.some((eq) => eq.attackValues);
  appendEquipmentHeaders(svgDoc, group, cols, headerY, attackValues);

  const displayEquipment = options.fitAll
    ? equipment
    : equipment.slice(0, maxRows);
  displayEquipment.forEach((eq, index) => {
    const row = options.fitAll ? svgDoc.createElementNS(SVG_NS, 'g') : group;
    if (options.fitAll) {
      row.setAttribute('data-equipment-id', eq.id);
      group.appendChild(row);
    }
    appendEquipmentRow(
      svgDoc,
      row,
      cols,
      eq,
      startY + index * rowHeight,
      options.fitAll,
    );
    if (options.fitAll)
      for (const text of row.querySelectorAll('text'))
        text.setAttribute('font-size', `${Math.min(6, rowHeight * 0.8)}px`);
  });

  if (options.fitAll) {
    const edges = [...Object.values(cols), x + width];
    for (const cell of group.querySelectorAll('text')) {
      const left = Number(cell.getAttribute('x'));
      const right = edges[edges.indexOf(left) + 1];
      cell.setAttribute('data-fit-width', String(right - left - 2 * unit));
    }
  }
  const parent = inventoryArea.parentNode;
  if (parent) {
    parent.insertBefore(group, inventoryArea.nextSibling);
  }
}

function appendEquipmentHeaders(
  svgDoc: Document,
  group: Element,
  cols: EquipmentColumns,
  headerY: number,
  attackValues: boolean,
): void {
  const headers = [
    { text: 'Qty', x: cols.qty },
    { text: 'Type', x: cols.name },
    { text: 'Loc', x: cols.loc },
    { text: 'Ht', x: cols.heat },
    ...(attackValues
      ? [
          { text: 'SRV', x: cols.min },
          { text: 'MRV', x: cols.sht },
          { text: 'LRV', x: cols.med },
          { text: 'ERV', x: cols.lng },
        ]
      : [
          { text: 'Dmg', x: cols.dmg },
          { text: 'Min', x: cols.min },
          { text: 'Sht', x: cols.sht },
          { text: 'Med', x: cols.med },
          { text: 'Lng', x: cols.lng },
        ]),
  ];

  headers.forEach((header) => {
    group.appendChild(
      createEquipmentText(svgDoc, header.x, headerY, header.text, true),
    );
  });
}

function appendEquipmentRow(
  svgDoc: Document,
  group: Element,
  cols: EquipmentColumns,
  equipment: IRecordSheetEquipment,
  rowY: number,
  complete = false,
): void {
  group.appendChild(
    createEquipmentText(
      svgDoc,
      cols.qty,
      rowY,
      String(complete ? equipment.quantity : equipment.quantity || 1),
      false,
    ),
  );

  const name =
    !complete && equipment.name.length > 16
      ? equipment.name.substring(0, 14) + '..'
      : equipment.name;
  const nameText = createEquipmentText(svgDoc, cols.name, rowY, name, false);
  group.appendChild(nameText);
  group.appendChild(
    createEquipmentText(svgDoc, cols.loc, rowY, equipment.locationAbbr, false),
  );

  if (equipment.isWeapon || equipment.isEquipment) {
    appendWeaponOrEquipmentColumns(svgDoc, group, cols, equipment, rowY);
    return;
  }

  if (equipment.isAmmo) {
    group.appendChild(
      createEquipmentText(
        svgDoc,
        cols.dmg,
        rowY,
        (
          complete
            ? equipment.ammoCount !== undefined
            : Boolean(equipment.ammoCount)
        )
          ? `(${equipment.ammoCount})`
          : '-',
        false,
      ),
    );
  }
}

function appendWeaponOrEquipmentColumns(
  svgDoc: Document,
  group: Element,
  cols: EquipmentColumns,
  equipment: IRecordSheetEquipment,
  rowY: number,
): void {
  const heatStr =
    equipment.heat === 0 || equipment.heat === '-'
      ? '-'
      : String(equipment.heat);
  group.appendChild(
    createEquipmentText(svgDoc, cols.heat, rowY, heatStr, false),
  );

  if (equipment.attackValues) {
    const columns = [cols.min, cols.sht, cols.med, cols.lng];
    equipment.attackValues.forEach((value, range) =>
      group.appendChild(
        createEquipmentText(
          svgDoc,
          columns[range] ?? cols.lng,
          rowY,
          value,
          false,
        ),
      ),
    );
    return;
  }

  const damageStr = equipment.damageCode
    ? `${equipment.damage} ${equipment.damageCode}`
    : String(equipment.damage || '-');
  group.appendChild(
    createEquipmentText(svgDoc, cols.dmg, rowY, damageStr, false),
  );

  const minStr =
    equipment.minimum === 0 || equipment.minimum === '-'
      ? '-'
      : String(equipment.minimum);
  group.appendChild(createEquipmentText(svgDoc, cols.min, rowY, minStr, false));

  group.appendChild(
    createEquipmentText(
      svgDoc,
      cols.sht,
      rowY,
      String(equipment.short || '-'),
      false,
    ),
  );
  group.appendChild(
    createEquipmentText(
      svgDoc,
      cols.med,
      rowY,
      String(equipment.medium || '-'),
      false,
    ),
  );
  group.appendChild(
    createEquipmentText(
      svgDoc,
      cols.lng,
      rowY,
      String(equipment.long || '-'),
      false,
    ),
  );
}

/**
 * Create a text element for equipment table entries
 */
function createEquipmentText(
  svgDoc: Document,
  x: number,
  y: number,
  content: string,
  isHeader: boolean,
): SVGTextElement {
  const text = svgDoc.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', String(x));
  text.setAttribute('y', String(y));
  text.setAttribute('fill', '#000000');
  text.setAttribute('font-size', '6px');
  if (isHeader) {
    text.setAttribute('font-weight', 'bold');
  }
  text.textContent = content;
  return text;
}
