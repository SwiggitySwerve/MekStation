import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import {
  RAW_DRAGONSTAR,
  RAW_INTREPID,
  RAW_BUS,
  importPortableAerospace,
} from '@/services/units/__tests__/smallCraftBlkArmorWeight.roundTrip.test-helpers';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

describe('Small Craft native BLK <armorWeight> import/export and cold round-trips', () => {
  describe('BLK export (BlkExportAerospace + BlkExportAerospaceMetadata)', () => {
    it('omits <armorWeight> for matching Small Craft states (including stock, ULP noise, and SI-bonus-only 0t)', async () => {
      for (const blk of [RAW_DRAGONSTAR, RAW_BUS, RAW_INTREPID]) {
        const state = mapAerospaceDefinitionToState(
          await importPortableAerospace(blk),
        );
        const exported = exportAerospaceUnit(state);
        expect(exported.success).toBe(true);
        expect(exported.content).not.toContain('<armorWeight>');
      }

      const dragonstar = mapAerospaceDefinitionToState(
        await importPortableAerospace(RAW_DRAGONSTAR),
      );

      // ULP noise around 16.5t must NOT emit <armorWeight>
      const noisy = exportAerospaceUnit({
        ...dragonstar,
        armorTonnage: 16.5 + 1e-15,
      });
      expect(noisy.success).toBe(true);
      expect(noisy.content).not.toContain('<armorWeight>');

      // SI-bonus-only points (<= 4 * 6 = 24) + paid 0t -> matching 0t, omit
      const store = createAerospaceStore(dragonstar);
      store.getState().clearAllArmor();
      store.getState().setArcArmor(AerospaceLocation.NOSE, 24);
      store.getState().setArmorTonnage(0);
      const siOnly = exportAerospaceUnit(store.getState());
      expect(siOnly.success).toBe(true);
      expect(siOnly.content).not.toContain('<armorWeight>');
    });

    it('emits <armorWeight> for divergent Small Craft states (including explicit 0, -0, clearAllArmor, SI change, and armor-type change)', async () => {
      const dragonstar = mapAerospaceDefinitionToState(
        await importPortableAerospace(RAW_DRAGONSTAR),
      );

      // Paid > installed
      const higherStore = createAerospaceStore(dragonstar);
      higherStore.getState().setArmorTonnage(18.5);
      const higherExport = exportAerospaceUnit(higherStore.getState());
      expect(higherExport.success).toBe(true);
      expect(higherExport.content).toContain(
        '<armorWeight>\n18.5\n</armorWeight>',
      );

      // Explicit 0 and -0 while installed is 16.5t
      for (const zero of [0, -0]) {
        const zeroExport = exportAerospaceUnit({
          ...dragonstar,
          armorTonnage: zero,
        });
        expect(zeroExport.success).toBe(true);
        expect(zeroExport.content).toContain(
          '<armorWeight>\n0\n</armorWeight>',
        );
      }

      // clearAllArmor keeps paid 16.5t while installed drops to 0t
      const clearedStore = createAerospaceStore(dragonstar);
      clearedStore.getState().clearAllArmor();
      const clearedExport = exportAerospaceUnit(clearedStore.getState());
      expect(clearedExport.success).toBe(true);
      expect(clearedExport.content).toContain(
        '<armorWeight>\n16.5\n</armorWeight>',
      );

      // setStructuralIntegrity(8): paid stays 16.5t while installed drops to 16.0t
      const siStore = createAerospaceStore(dragonstar);
      siStore.getState().setStructuralIntegrity(8);
      const siExport = exportAerospaceUnit(siStore.getState());
      expect(siExport.success).toBe(true);
      expect(siExport.content).toContain('<armorWeight>\n16.5\n</armorWeight>');

      // setArmorType(FERRO_FIBROUS_IS): paid stays 16.5t while installed drops to 15.0t
      const faStore = createAerospaceStore(dragonstar);
      faStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const faExport = exportAerospaceUnit(faStore.getState());
      expect(faExport.success).toBe(true);
      expect(faExport.content).toContain('<armorWeight>\n16.5\n</armorWeight>');

      // Trimming paid to match installed 15.0t omits <armorWeight> again
      faStore.getState().setArmorTonnage(15);
      const faMatched = exportAerospaceUnit(faStore.getState());
      expect(faMatched.success).toBe(true);
      expect(faMatched.content).not.toContain('<armorWeight>');
    });
  });
});
