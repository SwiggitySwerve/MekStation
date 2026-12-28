import type { IRecordSheetEquipment } from '@/types/printing';

import { ELEMENT_IDS, SVG_NS } from '../constants';
import { renderEquipmentTable } from '../equipment';
import {
  createEquipment,
  createMockSvgDocument,
  equipmentTextContents,
} from './equipment.test-helpers';

describe('ammo rendering', () => {
  it('should render "-" for ammo without ammoCount', () => {
    const doc = createMockSvgDocument();
    const ammo = createEquipment({
      name: 'LRM Ammo',
      isWeapon: false,
      isAmmo: true,
      ammoCount: undefined,
    });

    renderEquipmentTable(doc, [ammo]);

    const textContents = equipmentTextContents(doc);

    // Should have '-' for ammo without count
    expect(textContents).toContain('-');
  });

  it('should not render range columns for ammo', () => {
    const doc = createMockSvgDocument();
    const ammo = createEquipment({
      name: 'SRM Ammo',
      isWeapon: false,
      isAmmo: true,
      ammoCount: 15,
      short: 3,
      medium: 6,
      long: 9,
    });

    renderEquipmentTable(doc, [ammo]);

    const equipmentRows = doc.getElementById('equipment-rows');
    const textElements = equipmentRows?.getElementsByTagNameNS(SVG_NS, 'text');

    // Count non-header text elements for this row
    const nonHeaderTexts: string[] = [];
    if (textElements) {
      for (let i = 0; i < textElements.length; i++) {
        if (textElements[i].getAttribute('font-weight') !== 'bold') {
          nonHeaderTexts.push(textElements[i].textContent || '');
        }
      }
    }

    // Ammo row should have qty, name, loc, and ammo count (4 elements)
    // NOT the range values from the equipment object
    expect(nonHeaderTexts).not.toContain('3'); // short
    expect(nonHeaderTexts).not.toContain('6'); // medium (unless in ammo count)
    expect(nonHeaderTexts).not.toContain('9'); // long
  });
});

describe('multiple equipment types', () => {
  it('should render mixed weapons, ammo, and equipment', () => {
    const doc = createMockSvgDocument();
    const equipment: IRecordSheetEquipment[] = [
      createEquipment({
        name: 'Medium Laser',
        isWeapon: true,
        isAmmo: false,
      }),
      createEquipment({
        name: 'SRM 6',
        isWeapon: true,
        isAmmo: false,
      }),
      createEquipment({
        name: 'SRM Ammo',
        isWeapon: false,
        isAmmo: true,
        ammoCount: 15,
      }),
      createEquipment({
        name: 'Heat Sink',
        isWeapon: false,
        isAmmo: false,
        isEquipment: true,
      }),
    ];

    renderEquipmentTable(doc, equipment);

    const textContents = equipmentTextContents(doc);

    expect(textContents).toContain('Medium Laser');
    expect(textContents).toContain('SRM 6');
    expect(textContents).toContain('SRM Ammo');
    expect(textContents).toContain('Heat Sink');
    expect(textContents).toContain('(15)');
  });
});

describe('text element attributes', () => {
  it('should set correct attributes on text elements', () => {
    const doc = createMockSvgDocument();
    renderEquipmentTable(doc, [createEquipment()]);

    const equipmentRows = doc.getElementById('equipment-rows');
    const textElements = equipmentRows?.getElementsByTagNameNS(SVG_NS, 'text');

    const textEl = textElements![0];
    expect(textEl.getAttribute('fill')).toBe('#000000');
    expect(textEl.getAttribute('font-size')).toBe('6px');
    expect(textEl.getAttribute('x')).not.toBeNull();
    expect(textEl.getAttribute('y')).not.toBeNull();
  });
});

describe('inventory area attribute parsing', () => {
  it('should use default values when attributes are missing', () => {
    const doc = document.implementation.createDocument(SVG_NS, 'svg', null);

    // Create inventory area without attributes
    const inventoryArea = doc.createElementNS(SVG_NS, 'rect');
    inventoryArea.setAttribute('id', ELEMENT_IDS.INVENTORY);
    // No x, y, width, height attributes

    const parentGroup = doc.createElementNS(SVG_NS, 'g');
    parentGroup.appendChild(inventoryArea);
    doc.documentElement?.appendChild(parentGroup);

    // Should not throw and should use defaults
    expect(() => renderEquipmentTable(doc, [createEquipment()])).not.toThrow();

    const equipmentRows = doc.getElementById('equipment-rows');
    expect(equipmentRows).not.toBeNull();
  });
});

describe('edge cases', () => {
  it('should handle empty equipment array', () => {
    const doc = createMockSvgDocument();
    renderEquipmentTable(doc, []);

    const equipmentRows = doc.getElementById('equipment-rows');
    expect(equipmentRows).not.toBeNull();

    // Should still have headers
    const textElements = equipmentRows?.getElementsByTagNameNS(SVG_NS, 'text');
    expect(textElements?.length).toBe(9); // Just headers
  });

  it('should handle non-weapon, non-ammo, non-equipment items', () => {
    const doc = createMockSvgDocument();
    const item = createEquipment({
      name: 'Mystery Item',
      isWeapon: false,
      isAmmo: false,
      isEquipment: false,
    });

    renderEquipmentTable(doc, [item]);

    const textContents = equipmentTextContents(doc);

    // Should still render qty, name, and location
    expect(textContents).toContain('Mystery Item');
  });
});
