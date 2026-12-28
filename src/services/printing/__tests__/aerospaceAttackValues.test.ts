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
  renderEquipmentTable(doc, data.equipment);
  const printed = [...doc.querySelectorAll('text')].map((t) => t.textContent);
  expect(printed).toEqual(expect.arrayContaining(['SRV', 'MRV', 'LRV', 'ERV']));
  expect(printed).not.toContain('Dmg');
  expect(printed).toContain('16');
});

// MegaMek 48fcb2f64 ISGAC2.java:78-82, ISAC10i.java:75-77, ISAC15.java:76-77,
// ISTHBLB20XAC.java:71-74.
it.each([
  ['gac-2', 'GAC/2', ['4', '4', '4', '4']],
  ['ac-10i', 'AC/10i', ['10', '10', '10', '-']],
  ['ac-15', 'AC/15', ['15', '15', '-', '-']],
  ['lb-20-x-ac-thb', 'LB 20-X AC (THB)', ['12', '12', '12', '12']],
])('an aircraft prints the values of a %s', (id, name, values) => {
  const { equipment } = extractAerospaceData({
    id: 'a',
    name: 'Test',
    chassis: 'Test',
    model: '',
    tonnage: 50,
    techBase: 'Inner Sphere',
    rulesLevel: 'Experimental',
    era: '',
    equipment: [mount(id, name)],
  } as Parameters<typeof extractAerospaceData>[0]);
  expect(equipment.map((row) => row.attackValues)).toEqual([values]);
});

// A design saved without `isAmmo`, its round with the launcher's id.
it('prints no second launcher for an MRM bin saved without its mark', () => {
  const { equipment } = extractAerospaceData({
    id: 'a',
    name: 'Test',
    chassis: 'Test',
    model: '',
    tonnage: 50,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: '',
    equipment: [mount('mrm-20', 'MRM 20'), mount('mrm-20', 'MRM 20 Ammo')],
  } as Parameters<typeof extractAerospaceData>[0]);
  expect(equipment.map((row) => row.isWeapon)).toEqual([true, false]);
});
