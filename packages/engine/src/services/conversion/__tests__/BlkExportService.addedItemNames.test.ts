/**
 * An item added in the editor carries its catalog display name. The exported
 * file names it as MegaMek 48fcb2f64 reads it (EquipmentType.java:875-890), and
 * our own importer finds the same item under that name.
 */

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import {
  AerospaceLocation,
  BattleArmorLocation,
  ProtoMechLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  createAerospaceMountedEquipment,
  createDefaultAerospaceState,
} from '@/unit-editor/aerospaceState';
import {
  createBattleArmorMountedEquipment,
  createDefaultBattleArmorState,
} from '@/unit-editor/battleArmorState';
import {
  createDefaultProtoMechState,
  createProtoMechMountedEquipment,
} from '@/unit-editor/protoMechState';
import {
  createDefaultVehicleState,
  createVehicleMountedEquipment,
} from '@/unit-editor/vehicleState';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';

const lookup = getEquipmentLookupService();
const item = (id: string) => {
  const found = lookup.getById(id);
  if (!found) throw new Error(`not in the catalog: ${id}`);
  return found;
};
const vehicle = (id: string) => ({
  ...createDefaultVehicleState({
    name: 'Probe A',
    tonnage: 50,
    techBase: TechBase.CLAN,
  }),
  equipment: [
    createVehicleMountedEquipment(item(id), 'm', VehicleLocation.FRONT),
  ],
});
const fighter = (id: string) => ({
  ...createDefaultAerospaceState({
    name: 'Probe A',
    tonnage: 50,
    techBase: TechBase.CLAN,
  }),
  equipment: [
    createAerospaceMountedEquipment(item(id), 'm', AerospaceLocation.NOSE),
  ],
});
const protoMech = (id: string) => ({
  ...createDefaultProtoMechState({ name: 'Probe A', tonnage: 6 }),
  equipment: [
    createProtoMechMountedEquipment(item(id), 'm', ProtoMechLocation.TORSO),
  ],
});
const suit = (id: string) => ({
  ...createDefaultBattleArmorState({
    name: 'Probe A',
    techBase: TechBase.INNER_SPHERE,
  }),
  equipment: [
    createBattleArmorMountedEquipment(item(id), 'm', BattleArmorLocation.BODY),
  ],
});

function written(
  unit: Parameters<ReturnType<typeof getBlkExportService>['export']>[0],
) {
  const result = getBlkExportService().export(unit);
  if (!result.content) throw new Error(result.errors.join('; '));
  return result.content;
}

describe('names of added items in a BLK file', () => {
  beforeAll(() => lookup.initialize());

  it.each([
    ['vehicle', 'clan-uac-2', 'CLUltraAC2', vehicle],
    ['vehicle', 'uac-2', 'ISUltraAC2', vehicle],
    ['vehicle', 'hmga', 'Clan Heavy Machine Gun Array', vehicle],
    ['fighter', 'clan-uac-2', 'CLUltraAC2', fighter],
    ['fighter', 'lrm10-ios', 'Clan IOS LRM-10', fighter],
    ['ProtoMech', 'clan-uac-2', 'CLUltraAC2', protoMech],
    ['battle armor', 'balrm1', 'CLBALRM1', suit],
    ['battle armor', 'basrm4-os', 'Clan BA OS SRM-4', suit],
  ])(
    'a %s writes %s as %s and reads it back',
    async (_family, id, name, build) => {
      const content = written(build(id));
      const line = content
        .split('\n')
        .find(
          (text) => text.split(':')[0]?.toLowerCase() === name.toLowerCase(),
        );
      expect(line).toBeDefined();

      const imported = await importBLKDefinition(content);
      expect(imported.success).toBe(true);
      const read = getEquipmentEntry(name);
      const added = getEquipmentEntry(id);
      expect(read?.id).toBe(id);
      expect(read?.weight).toBe(added?.weight);
    },
  );

  it.each(['rac-2', 'ismga-registry'])(
    'reads the Inner Sphere name of %s on a Clan vehicle as that item',
    async (id) => {
      const imported = await importBLKDefinition(written(vehicle(id)));
      if (!imported.success) throw new Error(imported.error.message);
      const editor = mapFamilyState('vehicle', imported.data.definition, {
        source: 'custom',
        id: 'probe',
        family: 'vehicles',
      });
      expect(editor.state).toMatchObject({ equipment: [{ equipmentId: id }] });
    },
  );

  it('keeps the name a loaded file gave its item', () => {
    const unit = vehicle('clan-uac-2');
    const [mount] = unit.equipment;
    const content = written({
      ...unit,
      equipment: [{ ...mount!, name: 'Clan Ultra AC/2' }],
    });
    expect(content.split('\n')).toContain('Clan Ultra AC/2');
  });
});
