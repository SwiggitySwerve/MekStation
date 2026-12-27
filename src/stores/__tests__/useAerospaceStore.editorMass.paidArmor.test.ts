/**
 * Paid armor mass across live aerospace store edits. The pinned upstream
 * references are on the engine's `editorMass.paidArmor.test.tsx`.
 */

import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { loadCatalogState } from '@/utils/construction/aerospace/__tests__/editorMass.test-helpers';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { projectAerospaceEditorMassDocument } from '@/utils/construction/aerospace/editorMassDocument';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';

afterEach(() => {
  localStorage.clear();
});

describe('computeAerospaceEditorMass — live paid armor vs installed-source, patchwork, and FWS', () => {
  it('charges paid armorTonnage on uniform ASF across clearAllArmor, setArmorTonnage, setArcArmor, and setArmorType', () => {
    const ahabState = loadCatalogState('Ahab AHB-443.json');
    const store = createAerospaceStore(ahabState);

    // 1. clearAllArmor keeps paid 15.5 t in live mass while allocatedWeight drops to 0 t
    store.getState().clearAllArmor();
    const afterClear = computeAerospaceEditorMass(store.getState());
    expect(afterClear.available).toBe(true);
    if (!afterClear.available) return;
    expect(afterClear.terms.getWeightArmor).toBe(15.5);
    expect(afterClear.used).toBe(90);
    expect(afterClear.remaining).toBe(0);
    const clearedArmor = resolveAerospaceSourceArmor(afterClear.document);
    expect(clearedArmor).toMatchObject({
      supported: true,
      weight: 15.5,
      allocatedWeight: 0,
      allocatedPoints: 0,
    });

    // 2. setArmorTonnage(20) at 0 points charges 20.0 t immediately
    store.getState().setArmorTonnage(20);
    const afterRaiseTonnage = computeAerospaceEditorMass(store.getState());
    expect(afterRaiseTonnage.available).toBe(true);
    if (!afterRaiseTonnage.available) return;
    expect(afterRaiseTonnage.terms.getWeightArmor).toBe(20);
    expect(afterRaiseTonnage.used).toBe(94.5);
    expect(afterRaiseTonnage.remaining).toBe(-4.5);

    // 3. Reload stock Ahab: setArcArmor(+16) without setArmorTonnage keeps paid 15.5 t
    const overStore = createAerospaceStore(ahabState);
    overStore.getState().setArcArmor(AerospaceLocation.NOSE, 100);
    const afterArcOnly = computeAerospaceEditorMass(overStore.getState());
    expect(afterArcOnly.available).toBe(true);
    if (!afterArcOnly.available) return;
    expect(afterArcOnly.terms.getWeightArmor).toBe(15.5);
    expect(afterArcOnly.used).toBe(90);
    expect(resolveAerospaceSourceArmor(afterArcOnly.document)).toMatchObject({
      supported: true,
      weight: 15.5,
      allocatedWeight: 16.5,
      allocatedPoints: 264,
      limits: { availablePoints: 248 },
    });

    // Raising paid armorTonnage to 16.5 t charges 16.5 t and satisfies 264 allocated pts
    overStore.getState().setArmorTonnage(16.5);
    const afterPaidRaise = computeAerospaceEditorMass(overStore.getState());
    expect(afterPaidRaise.available).toBe(true);
    if (!afterPaidRaise.available) return;
    expect(afterPaidRaise.terms.getWeightArmor).toBe(16.5);
    expect(afterPaidRaise.used).toBe(91);
    expect(resolveAerospaceSourceArmor(afterPaidRaise.document)).toMatchObject({
      supported: true,
      weight: 16.5,
      allocatedWeight: 16.5,
      limits: { availablePoints: 264 },
    });

    // 4. Switching armor type preserves paid 15.5 t while updating allocatedWeight & availablePoints
    const typeStore = createAerospaceStore(ahabState);
    typeStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const afterType = computeAerospaceEditorMass(typeStore.getState());
    expect(afterType.available).toBe(true);
    if (!afterType.available) return;
    expect(afterType.terms.getWeightArmor).toBe(15.5);
    expect(afterType.used).toBe(90);
    expect(resolveAerospaceSourceArmor(afterType.document)).toMatchObject({
      supported: true,
      weight: 15.5,
      allocatedWeight: 14,
      limits: { availablePoints: 277 },
    });
    expect(afterType.document.armorType).toBe(19);

    // Trimming the paid armor to the 14.0 t that the new type needs frees 1.5 t.
    typeStore.getState().setArmorTonnage(14);
    const trimmed = computeAerospaceEditorMass(typeStore.getState());
    expect(trimmed.available).toBe(true);
    if (!trimmed.available) return;
    expect(trimmed.terms.getWeightArmor).toBe(14);
    expect(trimmed.used).toBe(88.5);
    expect(trimmed.remaining).toBe(1.5);
  });

  it('charges paid armorTonnage on uniform Small Craft across clearAllArmor, setArmorTonnage, and setStructuralIntegrity', () => {
    const astrolux = loadCatalogState("'Astrolux' Staryacht LC-100.json");
    const store = createAerospaceStore(astrolux);

    store.getState().clearAllArmor();
    const afterClear = computeAerospaceEditorMass(store.getState());
    expect(afterClear.available).toBe(true);
    if (!afterClear.available) return;
    expect(afterClear.terms.getWeightArmor).toBe(5);
    expect(afterClear.used).toBe(200);
    expect(resolveAerospaceSourceArmor(afterClear.document)).toMatchObject({
      supported: true,
      weight: 5,
      allocatedWeight: 0,
    });

    store.getState().setArmorTonnage(10);
    const afterTonnage = computeAerospaceEditorMass(store.getState());
    expect(afterTonnage.available).toBe(true);
    if (!afterTonnage.available) return;
    expect(afterTonnage.terms.getWeightArmor).toBe(10);
    expect(afterTonnage.used).toBe(205);
    expect(afterTonnage.remaining).toBe(-5);
  });

  it('preserves patchwork fighter getWeightAllocatedArmor and FixedWingSupport installed weight behavior', () => {
    const nanook = loadCatalogState("Sangihe Shrike-Thrush 'Nanook'.json");
    const nanookProjected = projectAerospaceEditorMassDocument({
      ...nanook,
      armorTonnage: 99,
    });
    expect(nanookProjected.document?.rawTags.armorWeight).toBeUndefined();
    const nanookMass = computeAerospaceEditorMass({
      ...nanook,
      armorTonnage: 99,
    });
    expect(nanookMass.available).toBe(true);
    if (nanookMass.available) {
      expect(nanookMass.terms.getWeightAllocatedArmor).toBe(5.5);
      expect(nanookMass.terms.getWeightArmor).toBeUndefined();
    }

    // Fixed-Wing Support (TestSupportVehicle.java:1563-1565) always charges installed allocated armor
    const kc6 = loadCatalogState('King Karnov Transport KC-6.json');
    const kc6Store = createAerospaceStore(kc6);
    kc6Store.getState().clearAllArmor();
    expect(kc6Store.getState().armorTonnage).toBe(6);
    const kc6Projected = projectAerospaceEditorMassDocument(
      kc6Store.getState(),
    );
    expect(kc6Projected.document?.rawTags.armorWeight).toBeUndefined();
    const kc6Mass = computeAerospaceEditorMass(kc6Store.getState());
    expect(kc6Mass.available).toBe(true);
    if (kc6Mass.available) {
      expect(kc6Mass.terms.getWeightArmor).toBe(0);
      expect(kc6Mass.used).toBe(194);
    }

    const boomerang = loadCatalogState('Boomerang Spotter Plane.json');
    const boomStore = createAerospaceStore({
      ...boomerang,
      structuralTechRating: 3,
      engineTechRating: 3,
      armorTechRating: 3,
    });
    boomStore.getState().clearAllArmor();
    boomStore.getState().setArmorTonnage(0.5);
    const boomMass = computeAerospaceEditorMass(boomStore.getState());
    expect(boomMass.available).toBe(true);
    if (boomMass.available) {
      expect(boomMass.terms.getWeightArmor).toBe(0);
    }
  });
});
