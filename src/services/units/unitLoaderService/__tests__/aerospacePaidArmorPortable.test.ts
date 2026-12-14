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

import fs from 'node:fs';
import path from 'node:path';

import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';
import { aerospaceSupportSaveFields } from '@/utils/serialization/CustomUnitSerializer.aerospace';
import { ARMOR_TYPE } from '@/utils/serialization/CustomUnitSerializer.tags';

import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';

function loadCatalogAerospace(fileName: string): AerospaceDefinition {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return parsed;
}

type ArmorWithPaidTonnage = NonNullable<AerospaceDefinition['armor']> & {
  paidTonnage?: number;
  armorWeight?: number;
};

function withPortableArmorFields(
  def: AerospaceDefinition,
  overrides: {
    readonly byArc?: Record<string, number>;
    readonly paidTonnage?: number;
    readonly armorWeight?: number;
  },
): AerospaceDefinition {
  const { aerospaceEditor: _dropped, ...portable } = def;
  const armor: ArmorWithPaidTonnage = {
    ...(portable.armor as ArmorWithPaidTonnage),
    ...(overrides.byArc ? { byArc: overrides.byArc } : {}),
    ...(overrides.paidTonnage !== undefined
      ? { paidTonnage: overrides.paidTonnage }
      : {}),
    ...(overrides.armorWeight !== undefined
      ? { armorWeight: overrides.armorWeight }
      : {}),
  };
  return {
    ...portable,
    armor,
  } as AerospaceDefinition;
}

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

    it('writes paidTonnage on uniform ASF only on meaningful divergence (clearAllArmor, armor-type change, explicit 0, and ULP noise guard)', () => {
      const ahab = mapAerospaceDefinitionToState(
        loadCatalogAerospace('Ahab AHB-443b.json'),
      );

      // IEEE-754 ULP noise around matching 15.5 t must NOT emit paidTonnage
      const noisy = { ...ahab, armorTonnage: 15.5 + 1e-15 };
      expect(
        Object.hasOwn(
          aerospaceSupportSaveFields(noisy, ARMOR_TYPE[noisy.armorType]).armor,
          'paidTonnage',
        ),
      ).toBe(false);

      // Invalid/negative armorTonnage fails closed (omitted)
      for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const bad = { ...ahab, armorTonnage: invalid };
        expect(
          Object.hasOwn(
            aerospaceSupportSaveFields(bad, ARMOR_TYPE[bad.armorType]).armor,
            'paidTonnage',
          ),
        ).toBe(false);
      }

      // clearAllArmor() keeps paid 15.5 t while installed drops to 0 t -> emits paidTonnage: 15.5
      const clearedStore = createAerospaceStore(ahab);
      clearedStore.getState().clearAllArmor();
      const cleared = clearedStore.getState();
      expect(
        (
          aerospaceSupportSaveFields(cleared, ARMOR_TYPE[cleared.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(15.5);

      // Zero paid + zero installed -> matches, omit paidTonnage
      clearedStore.getState().setArmorTonnage(0);
      const zeroZero = clearedStore.getState();
      expect(
        Object.hasOwn(
          aerospaceSupportSaveFields(zeroZero, ARMOR_TYPE[zeroZero.armorType])
            .armor,
          'paidTonnage',
        ),
      ).toBe(false);

      // setArmorType(HEAVY_FERRO) keeps paid 15.5 t while installed drops to 14.0 t -> emits paidTonnage: 15.5
      const heavyStore = createAerospaceStore(ahab);
      heavyStore.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
      const heavy = heavyStore.getState();
      expect(
        (
          aerospaceSupportSaveFields(heavy, ARMOR_TYPE[heavy.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(15.5);

      // Explicit paidTonnage = 0 with allocated points > 0 -> emits paidTonnage: 0
      const zeroPaidStore = createAerospaceStore(ahab);
      zeroPaidStore.getState().setArmorTonnage(0);
      const zeroPaid = zeroPaidStore.getState();
      const zeroPaidSupport = aerospaceSupportSaveFields(
        zeroPaid,
        ARMOR_TYPE[zeroPaid.armorType],
      );
      expect(Object.hasOwn(zeroPaidSupport.armor, 'paidTonnage')).toBe(true);
      expect(
        (zeroPaidSupport.armor as { paidTonnage?: number }).paidTonnage,
      ).toBe(0);
    });

    it('writes paidTonnage on uniform ConventionalFighter when divergent (including explicit 0)', () => {
      const cf = mapAerospaceDefinitionToState(
        loadCatalogAerospace('Bluehawk Combat Support Fighter MSF-42.json'),
      );
      const store = createAerospaceStore(cf);
      store.getState().setArmorTonnage(cf.armorTonnage + 2);
      const higher = store.getState();
      expect(
        (
          aerospaceSupportSaveFields(higher, ARMOR_TYPE[higher.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(cf.armorTonnage + 2);

      store.getState().setArmorTonnage(0);
      const zeroPaid = store.getState();
      expect(
        (
          aerospaceSupportSaveFields(zeroPaid, ARMOR_TYPE[zeroPaid.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(0);
    });

    it('writes paidTonnage on SmallCraft when divergent from SI-bonus installed allocation (including 0 and SI-only arcs)', () => {
      const astrolux = mapAerospaceDefinitionToState(
        loadCatalogAerospace("'Astrolux' Staryacht LC-100.json"),
      );
      const store = createAerospaceStore(astrolux);

      // clearAllArmor preserves paid armorTonnage while installed drops to 0 t
      store.getState().clearAllArmor();
      const cleared = store.getState();
      expect(cleared.armorTonnage).toBeGreaterThan(0);
      expect(
        (
          aerospaceSupportSaveFields(cleared, ARMOR_TYPE[cleared.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(astrolux.armorTonnage);

      // With SI-bonus-only points (<= 4 * SI -> installed = 0 t) and paid = 0 t, omit paidTonnage
      store
        .getState()
        .setArcArmor(AerospaceLocation.NOSE, astrolux.structuralIntegrity * 4);
      store.getState().setArmorTonnage(0);
      const siOnlyMatching = store.getState();
      expect(
        Object.hasOwn(
          aerospaceSupportSaveFields(
            siOnlyMatching,
            ARMOR_TYPE[siOnlyMatching.armorType],
          ).armor,
          'paidTonnage',
        ),
      ).toBe(false);

      // Paid 0 t while installed > 0 t emits paidTonnage: 0
      const zeroPaidStore = createAerospaceStore(astrolux);
      zeroPaidStore.getState().setArmorTonnage(0);
      const zeroPaid = zeroPaidStore.getState();
      expect(
        (
          aerospaceSupportSaveFields(zeroPaid, ARMOR_TYPE[zeroPaid.armorType])
            .armor as { paidTonnage?: number }
        ).paidTonnage,
      ).toBe(0);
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

    it('round-trips divergent paidTonnage (including 0) idempotently through save-fields and portable reopen without aerospaceEditor', () => {
      const cases = [
        {
          fileName: 'Ahab AHB-443b.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().clearAllArmor();
          },
          expectedPaid: 15.5,
          expectedAllocated: 0,
        },
        {
          fileName: 'Ahab AHB-443b.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(0);
          },
          expectedPaid: 0,
          expectedAllocated: 15.5,
        },
        {
          fileName: 'Bluehawk Combat Support Fighter MSF-42.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(7.5);
          },
          expectedPaid: 7.5,
          expectedAllocated: 3,
        },
        {
          fileName: "'Astrolux' Staryacht LC-100.json",
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(0);
          },
          expectedPaid: 0,
          expectedAllocated: 5,
        },
      ] as const;

      for (const scenario of cases) {
        const baseDef = loadCatalogAerospace(scenario.fileName);
        const store = createAerospaceStore(
          mapAerospaceDefinitionToState(baseDef),
        );
        scenario.mutate(store);
        const edited = store.getState();

        const firstSave = aerospaceSupportSaveFields(
          edited,
          ARMOR_TYPE[edited.armorType],
        );
        const paidTonnage = (firstSave.armor as { paidTonnage?: number })
          .paidTonnage;
        expect(paidTonnage).toBe(scenario.expectedPaid);

        const isSmallCraft = baseDef.subType === 'SmallCraft';
        const byArc: Record<string, number> = isSmallCraft
          ? {
              NOSE: edited.armorAllocation[AerospaceLocation.NOSE],
              LEFT_SIDE: edited.armorAllocation[AerospaceLocation.LEFT_WING],
              RIGHT_SIDE: edited.armorAllocation[AerospaceLocation.RIGHT_WING],
              AFT: edited.armorAllocation[AerospaceLocation.AFT],
            }
          : {
              NOSE: edited.armorAllocation[AerospaceLocation.NOSE],
              LEFT_WING: edited.armorAllocation[AerospaceLocation.LEFT_WING],
              RIGHT_WING: edited.armorAllocation[AerospaceLocation.RIGHT_WING],
              AFT: edited.armorAllocation[AerospaceLocation.AFT],
            };
        const reopened = mapAerospaceDefinitionToState(
          withPortableArmorFields(baseDef, { byArc, paidTonnage }),
        );
        expect(reopened.armorTonnage).toBe(scenario.expectedPaid);

        const reopenedMass = computeAerospaceEditorMass(reopened);
        expect(reopenedMass.available).toBe(true);
        if (reopenedMass.available) {
          expect(reopenedMass.terms.getWeightArmor).toBe(scenario.expectedPaid);
          const armor = resolveAerospaceSourceArmor(reopenedMass.document);
          expect(armor.supported).toBe(true);
          if (armor.supported) {
            expect(armor.weight).toBe(scenario.expectedPaid);
            expect(armor.allocatedWeight).toBe(scenario.expectedAllocated);
          }
        }

        const secondSave = aerospaceSupportSaveFields(
          reopened,
          ARMOR_TYPE[reopened.armorType],
        );
        expect(secondSave.armor).toEqual(firstSave.armor);
      }
    });

    it('round-trips divergent paidTonnage (including 0) through real serializeCustomAerospaceState + UnitContract.parse with aerospaceEditor stripped', () => {
      const cases = [
        {
          fileName: 'Ahab AHB-443b.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().clearAllArmor();
          },
          expectedPaid: 15.5,
          expectedAllocated: 0,
        },
        {
          fileName: 'Ahab AHB-443b.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(0);
          },
          expectedPaid: 0,
          expectedAllocated: 15.5,
        },
        {
          fileName: 'Bluehawk Combat Support Fighter MSF-42.json',
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(0);
          },
          expectedPaid: 0,
          expectedAllocated: 3,
        },
        {
          fileName: "'Astrolux' Staryacht LC-100.json",
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().clearAllArmor();
          },
          expectedPaid: 5,
          expectedAllocated: 0,
        },
        {
          fileName: "'Astrolux' Staryacht LC-100.json",
          mutate: (store: ReturnType<typeof createAerospaceStore>) => {
            store.getState().setArmorTonnage(0);
          },
          expectedPaid: 0,
          expectedAllocated: 5,
        },
      ] as const;

      for (const scenario of cases) {
        const baseDef = loadCatalogAerospace(scenario.fileName);
        const store = createAerospaceStore(
          mapAerospaceDefinitionToState(baseDef),
        );
        scenario.mutate(store);
        const edited = store.getState();

        const saved = serializeCustomAerospaceState(edited, {
          id: edited.id,
          chassis: edited.chassis,
          variant: edited.model,
          era: Era.DARK_AGE,
        });
        expect(saved.armor?.paidTonnage).toBe(scenario.expectedPaid);

        const { aerospaceEditor: _stripped, ...portableRaw } = JSON.parse(
          JSON.stringify(saved),
        );
        const parsed = UnitContract.parse(portableRaw);
        if (!isDefinitionForFamily('aerospace', parsed)) {
          throw new Error('Expected aerospace contract');
        }
        expect(parsed.armor?.paidTonnage).toBe(scenario.expectedPaid);

        const reopened = mapAerospaceDefinitionToState(parsed);
        expect(reopened.armorTonnage).toBe(scenario.expectedPaid);

        const mass = computeAerospaceEditorMass(reopened);
        expect(mass.available).toBe(true);
        if (mass.available) {
          expect(mass.terms.getWeightArmor).toBe(scenario.expectedPaid);
          const armor = resolveAerospaceSourceArmor(mass.document);
          expect(armor.supported).toBe(true);
          if (armor.supported) {
            expect(armor.weight).toBe(scenario.expectedPaid);
            expect(armor.allocatedWeight).toBe(scenario.expectedAllocated);
          }
        }

        const reSaved = serializeCustomAerospaceState(reopened, {
          id: reopened.id,
          chassis: reopened.chassis,
          variant: reopened.model,
          era: Era.DARK_AGE,
        });
        expect(reSaved.armor?.paidTonnage).toBe(scenario.expectedPaid);
      }

      // FWS & Patchwork saves stay schema-valid with paidTonnage omitted
      for (const fileName of [
        'King Karnov Transport KC-6.json',
        "Sangihe Shrike-Thrush 'Nanook'.json",
      ]) {
        const state = mapAerospaceDefinitionToState(
          loadCatalogAerospace(fileName),
        );
        const mutated = { ...state, armorTonnage: 17.25 };
        const saved = serializeCustomAerospaceState(mutated, {
          id: mutated.id,
          chassis: mutated.chassis,
          variant: mutated.model,
          era: Era.DARK_AGE,
        });
        expect(Object.hasOwn(saved.armor ?? {}, 'paidTonnage')).toBe(false);
      }
    });
  });
});
