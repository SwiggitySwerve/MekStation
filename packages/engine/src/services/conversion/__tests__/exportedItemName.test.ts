/**
 * An MTF file names an item in its critical slots. MegaMek reads the slot text
 * alone (MtfFile.java:942-1052, 48fcb2f64), so a display name such as
 * "Ultra AC/2 (Clan)" loses the gun.
 */

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { getMTFExportService } from '@/services/conversion/MTFExportService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { exportedSlotText } from '../exportedItemName';

const slot = { location: 'LEFT_TORSO', index: 0 };

describe('names of items in critical slots', () => {
  beforeAll(() => getEquipmentLookupService().initialize());

  it('writes an added Clan gun as MegaMek reads it and reads it back', async () => {
    const item = getEquipmentLookupService().getById('clan-uac-5');
    if (!item) throw new Error('clan-uac-5 is missing');
    const state = createDefaultUnitState({
      name: 'Probe A',
      tonnage: 100,
      techBase: TechBase.CLAN,
      walkMP: 3,
    });
    const gun = {
      ...createCalculatedEquipment(item, 'added', state),
      location: MechLocation.LEFT_TORSO,
      slots: [0, 1, 2],
    };
    const saved = serializeCustomUnitState(
      { ...state, equipment: [...state.equipment, gun] },
      { id: 'x', chassis: 'Probe', variant: 'A', era: Era.DARK_AGE },
    );
    const { content } = getMTFExportService().export(saved);
    const lines = content?.split('\n') ?? [];
    expect(lines.filter((line) => line === 'CLUltraAC5')).toHaveLength(3);

    const read = await importMTFDefinition(content ?? '');
    if (!read.success) throw new Error(read.error.message);
    const reopened = new UnitLoaderService().mapToUnitState(
      read.data.definition as IRawSerializedUnit,
      false,
    );
    expect(
      reopened.equipment.find((mount) => mount.equipmentId === 'clan-uac-5'),
    ).toMatchObject({ weight: 7 });
  });

  it('keeps the marks of the slot and both bins of a shared slot', () => {
    const at = { location: 'LEFT_TORSO', slots: [0] };
    expect(
      exportedSlotText('Ultra AC/2 (Clan) (OMNIPOD)', slot, [
        { id: 'clan-uac-2', ...at },
      ]),
    ).toBe('CLUltraAC2 (OMNIPOD)');
    expect(
      exportedSlotText('Heavy Gauss Ammo|Heavy Gauss Ammo', slot, [
        { id: 'heavy-gauss-ammo', ...at },
      ]),
    ).toBe('ISHeavyGauss Ammo|ISHeavyGauss Ammo');
  });

  it('keeps the text of a slot that names no item of the unit', () => {
    expect(exportedSlotText('Ultra AC/2 (Clan)', slot, [])).toBe(
      'Ultra AC/2 (Clan)',
    );
  });
});
