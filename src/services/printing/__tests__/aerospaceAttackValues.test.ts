import { extractAerospaceData } from '@/services/printing/recordsheet/dataExtractors.aerospace';
import { SVG_NS } from '@/services/printing/svgRecordSheetRenderer/constants';
import { renderEquipmentTable } from '@/services/printing/svgRecordSheetRenderer/equipment';

import { initializeEquipment } from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);

const mount = (equipmentId: string, name: string, location = 'Nose') => ({
  id: `${equipmentId}-${location}`,
  equipmentId,
  name,
  location,
});

it('an aircraft prints attack values by range, Artemis in its own location', () => {
  const data = extractAerospaceData({
    id: 'a',
    name: 'Test',
    chassis: 'Test',
    model: '',
    tonnage: 50,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: '',
    equipment: [
      mount('medium-laser', 'Medium Laser'),
      mount('lrm-20', 'LRM 20'),
      mount('isartemisiv', 'ISArtemisIV'),
      mount('lrm-20', 'LRM 20', 'Aft'),
      mount('lrm-20-ammo', 'LRM 20 Ammo'),
    ],
  } as Parameters<typeof extractAerospaceData>[0]);
  expect(data.equipment.map((row) => row.attackValues)).toEqual([
    ['5', '-', '-', '-'],
    ['16', '16', '16', '-'],
    [],
    ['12', '12', '12', '-'],
    [],
  ]);

  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}"><rect id="inventory" x="0" y="0" width="216" height="185"/></svg>`,
    'image/svg+xml',
  );
  renderEquipmentTable(doc, data.equipment, { fitAll: true });
  const printed = [...doc.querySelectorAll('text')].map((t) => t.textContent);
  expect(printed).toEqual(expect.arrayContaining(['SRV', 'MRV', 'LRV', 'ERV']));
  expect(printed).not.toContain('Dmg');
  expect(printed).toContain('16');
});
