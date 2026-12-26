/**
 * Every name an export writes for MegaMek (`megamek-names.json`) is one our own
 * import knows, as the same item.
 */

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import {
  AerospaceLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  createAerospaceMountedEquipment,
  createDefaultAerospaceState,
} from '@/unit-editor/aerospaceState';
import {
  createDefaultVehicleState,
  createVehicleMountedEquipment,
} from '@/unit-editor/vehicleState';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import NAMES from '@/utils/construction/megamek-names.json';
import { isKnownSourceEquipment } from '@/utils/validation/failedEquipment';

import facts from '../../../../../../scripts/equipment-catalog/export-name-facts.json';

/** What MegaMek reads under each exported name. */
const readBy: Readonly<Record<string, string | null | (string | null)[]>> =
  facts.names;
const lookup = getEquipmentLookupService();
const nameOf = (id: string, isBin: boolean) =>
  (isBin ? NAMES.ammunition : NAMES.equipment)[id as never] as
    | string
    | undefined;

/** Every item of the name table, bins and launchers with one id apart. */
const addedItems = () =>
  lookup.getAllEquipment().flatMap((item) => {
    const name = nameOf(
      item.id,
      item.category === EquipmentCategory.AMMUNITION,
    );
    return name ? [{ item, name }] : [];
  });

describe('exported names in our own import', () => {
  beforeAll(async () => {
    await lookup.initialize();
    await getEquipmentRegistry().initialize();
  });

  it.each([true, false])(
    "are known in a 'Mech file (Clan unit: %s)",
    (isClan) => {
      const names = [
        ...Object.values(NAMES.equipment),
        ...Object.values(NAMES.ammunition),
      ];
      expect(
        names.filter(
          (name) =>
            !isKnownSourceEquipment(name, {
              family: 'mtf-crit',
              isClan,
              isMixedTech: false,
            }),
        ),
      ).toEqual([]);
    },
  );

  it.each([
    ['vehicle', TechBase.CLAN],
    ['vehicle', TechBase.INNER_SPHERE],
    ['aerospace', TechBase.CLAN],
    ['aerospace', TechBase.INNER_SPHERE],
  ] as const)('give a %s of the %s its items back', async (family, side) => {
    const added = addedItems();
    expect(added.length).toBeGreaterThan(400);
    const base = { name: 'Probe A', tonnage: 50, techBase: side };
    const unit =
      family === 'vehicle'
        ? {
            ...createDefaultVehicleState(base),
            equipment: added.map(({ item }, index) =>
              createVehicleMountedEquipment(
                item,
                `m${index}`,
                VehicleLocation.FRONT,
              ),
            ),
          }
        : {
            ...createDefaultAerospaceState(base),
            equipment: added.map(({ item }, index) =>
              createAerospaceMountedEquipment(
                item,
                `m${index}`,
                AerospaceLocation.NOSE,
              ),
            ),
          };
    const written = getBlkExportService().export(unit);
    if (!written.content) throw new Error(written.errors.join('; '));
    const imported = await importBLKDefinition(written.content);
    if (!imported.success) throw new Error(imported.error.message);
    const definition = imported.data.definition as unknown as {
      blkSource: { diagnostics: { errors: string[] } };
    };
    expect(
      definition.blkSource.diagnostics.errors.filter((error) =>
        error.includes('Failed to Load'),
      ),
    ).toEqual([]);

    const editor = mapFamilyState(family, imported.data.definition, {
      source: 'custom',
      id: 'probe',
      family: family === 'vehicle' ? 'vehicles' : 'aerospace',
    });
    const read = (
      editor.state as unknown as { equipment: { equipmentId: string }[] }
    ).equipment.map((mount) => mount.equipmentId);
    const isSame = (text: string | undefined, index: number) => {
      const { item, name } = added[index]!;
      const isBin = item.category === EquipmentCategory.AMMUNITION;
      const find = isBin ? getAmmunitionEntry : getEquipmentEntry;
      // A loaded fighter keeps the file's text; its readers look the item up.
      const id = text && (family === 'aerospace' ? find(text)?.id : text);
      if (!id || id === item.id) return id === item.id;
      // Two records may be one MegaMek item.
      const other = nameOf(id, isBin) ?? find(id)?.name ?? '';
      return readBy[other] !== undefined && readBy[other] === readBy[name];
    };
    expect(
      added.flatMap(({ item, name }, index) =>
        isSame(read[index], index) ? [] : [`${item.id} ${name} ${read[index]}`],
      ),
    ).toEqual([]);
  });
});
