/**
 * Portable uniform aerospace paid armor tonnage (`armor.paidTonnage`) write and
 * reopen parity across AeroSpaceFighter, ConventionalFighter, and SmallCraft,
 * plus preservation guards for FixedWingSupport, Patchwork ASF, matching stock
 * payloads, and explicit native SmallCraft `armorWeight`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:584-586,600-616` (`getWeightArmor` vs `getWeightAllocatedArmor`)
 * - `TestAero.java:1105-1109` (uniform ASF/CF paid vs patchwork allocated)
 * - `TestSmallCraft.java:844` (SmallCraft paid `getWeightArmor()`)
 * - `TestSupportVehicle.java:773-774,1563-1565` (FixedWingSupport installed `getArmorWeight()`)
 * - `BLKFile.java:1371-1373`, `BLKSmallCraftFile.java:200-204`
 * - `BLKAeroSpaceFighterFile.java:212`, `BLKConvFighterFile.java:174`, `BLKFixedWingSupportFile.java:168`
 */

import { Era } from '@/types/temporal/Era';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';
import { aerospaceSupportSaveFields } from '@/utils/serialization/CustomUnitSerializer.aerospace';
import { ARMOR_TYPE } from '@/utils/serialization/CustomUnitSerializer.tags';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import {
  loadCatalogAerospace,
  withPortableArmorFields,
} from './aerospacePaidArmorPortable.test-helpers';

describe('portable uniform aerospace armor.paidTonnage serialization and reopen', () => {
  describe('save-side divergence gating (CustomUnitSerializer.aerospace)', () => {
    it('omits paidTonnage for matching stock ASF, ConventionalFighter, and SmallCraft designs', () => {
      for (const fileName of [
        'Ahab AHB-443b.json',
        'Bluehawk Combat Support Fighter MSF-42.json',
        "'Astrolux' Staryacht LC-100.json",
      ]) {
        const state = mapAerospaceDefinitionToState(
          loadCatalogAerospace(fileName),
        );
        const support = aerospaceSupportSaveFields(
          state,
          ARMOR_TYPE[state.armorType],
        );
        expect(Object.hasOwn(support.armor, 'paidTonnage')).toBe(false);

        const saved = serializeCustomAerospaceState(state, {
          id: state.id,
          chassis: state.chassis,
          variant: state.model,
          era: Era.DARK_AGE,
        });
        expect(Object.hasOwn(saved.armor ?? {}, 'paidTonnage')).toBe(false);
      }
    });

    it('never writes paidTonnage for FixedWingSupport or Patchwork ASF even when armorTonnage diverges', () => {
      const fws = mapAerospaceDefinitionToState(
        loadCatalogAerospace('King Karnov Transport KC-6.json'),
      );
      for (const paid of [0, 17.25, 42]) {
        const mutatedFws = { ...fws, armorTonnage: paid };
        expect(
          Object.hasOwn(
            aerospaceSupportSaveFields(
              mutatedFws,
              ARMOR_TYPE[mutatedFws.armorType],
            ).armor,
            'paidTonnage',
          ),
        ).toBe(false);
      }

      const nanook = mapAerospaceDefinitionToState(
        loadCatalogAerospace("Sangihe Shrike-Thrush 'Nanook'.json"),
      );
      for (const paid of [0, 25]) {
        const mutatedNanook = { ...nanook, armorTonnage: paid };
        expect(
          Object.hasOwn(
            aerospaceSupportSaveFields(
              mutatedNanook,
              ARMOR_TYPE[mutatedNanook.armorType],
            ).armor,
            'paidTonnage',
          ),
        ).toBe(false);
      }
    });
  });

  describe('portable reopen restoration (aerospaceDefinitionMapper)', () => {
    it('restores armor.paidTonnage (including 0) on portable uniform ASF without aerospaceEditor and keeps independent allocatedWeight', () => {
      const baseDef = loadCatalogAerospace('Ahab AHB-443b.json');

      // Paid 15.5 t with 0 allocated points
      const clearedDef = withPortableArmorFields(baseDef, {
        byArc: { NOSE: 0, LEFT_WING: 0, RIGHT_WING: 0, AFT: 0 },
        paidTonnage: 15.5,
      });
      const clearedState = mapAerospaceDefinitionToState(clearedDef);
      expect(clearedState.armorTonnage).toBe(15.5);
      const clearedMass = computeAerospaceEditorMass(clearedState);
      expect(clearedMass.available).toBe(true);
      if (!clearedMass.available) return;
      expect(clearedMass.terms.getWeightArmor).toBe(15.5);
      const clearedArmor = resolveAerospaceSourceArmor(clearedMass.document);
      expect(clearedArmor.supported).toBe(true);
      if (clearedArmor.supported) {
        expect(clearedArmor.weight).toBe(15.5);
        expect(clearedArmor.allocatedWeight).toBe(0);
      }

      // Paid 0 t with 277 allocated points (15.5 t installed)
      const zeroPaidDef = withPortableArmorFields(baseDef, {
        paidTonnage: 0,
      });
      const zeroPaidState = mapAerospaceDefinitionToState(zeroPaidDef);
      expect(zeroPaidState.armorTonnage).toBe(0);
      const zeroPaidMass = computeAerospaceEditorMass(zeroPaidState);
      expect(zeroPaidMass.available).toBe(true);
      if (!zeroPaidMass.available) return;
      expect(zeroPaidMass.terms.getWeightArmor).toBe(0);
      const zeroPaidArmor = resolveAerospaceSourceArmor(zeroPaidMass.document);
      expect(zeroPaidArmor.supported).toBe(true);
      if (zeroPaidArmor.supported) {
        expect(zeroPaidArmor.weight).toBe(0);
        expect(zeroPaidArmor.allocatedWeight).toBe(15.5);
      }
    });

    it('restores armor.paidTonnage (including 0) on portable ConventionalFighter and SmallCraft', () => {
      const cfDef = loadCatalogAerospace(
        'Bluehawk Combat Support Fighter MSF-42.json',
      );
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(cfDef, { paidTonnage: 9.5 }),
        ).armorTonnage,
      ).toBe(9.5);
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(cfDef, { paidTonnage: 0 }),
        ).armorTonnage,
      ).toBe(0);

      const scDef = loadCatalogAerospace("'Astrolux' Staryacht LC-100.json");
      const scCleared = mapAerospaceDefinitionToState(
        withPortableArmorFields(scDef, {
          byArc: { NOSE: 0, LEFT_SIDE: 0, RIGHT_SIDE: 0, AFT: 0 },
          paidTonnage: 18.5,
        }),
      );
      expect(scCleared.armorTonnage).toBe(18.5);
      const scClearedMass = computeAerospaceEditorMass(scCleared);
      expect(scClearedMass.available).toBe(true);
      if (scClearedMass.available) {
        expect(scClearedMass.terms.getWeightArmor).toBe(18.5);
        const scArmor = resolveAerospaceSourceArmor(scClearedMass.document);
        expect(scArmor.supported && scArmor.allocatedWeight).toBe(0);
      }

      const scZeroPaid = mapAerospaceDefinitionToState(
        withPortableArmorFields(scDef, { paidTonnage: 0 }),
      );
      expect(scZeroPaid.armorTonnage).toBe(0);
      const scZeroMass = computeAerospaceEditorMass(scZeroPaid);
      expect(scZeroMass.available).toBe(true);
      if (scZeroMass.available) {
        expect(scZeroMass.terms.getWeightArmor).toBe(0);
        const scArmor = resolveAerospaceSourceArmor(scZeroMass.document);
        expect(scArmor.supported && scArmor.allocatedWeight).toBeGreaterThan(0);
      }
    });

    it('retains explicit native SmallCraft armorWeight when armor.paidTonnage is absent and prefers paidTonnage when both exist', () => {
      const scDef = loadCatalogAerospace("'Astrolux' Staryacht LC-100.json");
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(scDef, { armorWeight: 22.5 }),
        ).armorTonnage,
      ).toBe(22.5);
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(scDef, { armorWeight: 0 }),
        ).armorTonnage,
      ).toBe(0);
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(scDef, {
            paidTonnage: 14,
            armorWeight: 22.5,
          }),
        ).armorTonnage,
      ).toBe(14);

      // Non-SmallCraft ignores armor.armorWeight (BLKFile.java:1371)
      const asfDef = loadCatalogAerospace('Ahab AHB-443b.json');
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(asfDef, { armorWeight: 99 }),
        ).armorTonnage,
      ).toBe(15.5);
    });

    it('ignores armor.paidTonnage on FixedWingSupport, Patchwork ASF, and invalid values', () => {
      const fwsDef = loadCatalogAerospace('King Karnov Transport KC-6.json');
      const fwsBaseline = mapAerospaceDefinitionToState(fwsDef).armorTonnage;
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(fwsDef, { paidTonnage: 42 }),
        ).armorTonnage,
      ).toBe(fwsBaseline);
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(fwsDef, { paidTonnage: 0 }),
        ).armorTonnage,
      ).toBe(fwsBaseline);

      const nanookDef = loadCatalogAerospace(
        "Sangihe Shrike-Thrush 'Nanook'.json",
      );
      const nanookBaseline =
        mapAerospaceDefinitionToState(nanookDef).armorTonnage;
      expect(
        mapAerospaceDefinitionToState(
          withPortableArmorFields(nanookDef, { paidTonnage: 42 }),
        ).armorTonnage,
      ).toBe(nanookBaseline);

      const asfDef = loadCatalogAerospace('Ahab AHB-443b.json');
      for (const invalid of [-0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          mapAerospaceDefinitionToState(
            withPortableArmorFields(asfDef, { paidTonnage: invalid }),
          ).armorTonnage,
        ).toBe(15.5);
      }
    });
  });
});
