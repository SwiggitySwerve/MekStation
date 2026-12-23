import fs from 'node:fs';
import path from 'node:path';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
} from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '../editorMass';
import { resolveAerospaceSourceArmor } from '../sourceArmor';

function loadCatalogAerospaceState(fileName: string) {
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
  return {
    definition: parsed,
    state: mapAerospaceDefinitionToState(parsed),
  };
}

function makeTestEquipment(
  id: string,
  name: string,
  weight: number,
  category: EquipmentCategory = EquipmentCategory.ENERGY_WEAPON,
): IEquipmentItem {
  return {
    id,
    name,
    category,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight,
    criticalSlots: 1,
    costCBills: 40000,
    battleValue: 46,
    heat: 3,
    introductionYear: 2470,
  };
}

describe('computeAerospaceEditorMass', () => {
  describe('unedited catalog aerospace units via single sourceMass owner', () => {
    it('computes exact 90.0t (0.0t free) for Ahab AHB-443 instead of the legacy 56.5t total', () => {
      const { state } = loadCatalogAerospaceState('Ahab AHB-443.json');
      const result = computeAerospaceEditorMass(state);

      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.verifier).toBe('TestAero');
      expect(result.terms).toEqual({
        getWeightEngine: 14.5,
        getWeightControls: 3,
        getWeightFuel: 5,
        getWeightHeatSinks: 4,
        getWeightArmor: 15.5,
        getWeightMisc: 0,
        getWeightMiscEquip: 0,
        getWeightWeapon: 36,
        getWeightAmmo: 12,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      });
      expect(result.exact).toBe(90);
      expect(result.used).toBe(90);
      expect(result.remaining).toBe(0);
    });

    it('preserves patchwork armorTypeByArc and XXL engine on Sangihe Shrike-Thrush Nanook', () => {
      const { state } = loadCatalogAerospaceState(
        "Sangihe Shrike-Thrush 'Nanook'.json",
      );
      const result = computeAerospaceEditorMass(state);

      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.verifier).toBe('TestAero');
      expect(result.terms.getWeightAllocatedArmor).toBe(5.5);
      expect(result.terms.getWeightArmor).toBeUndefined();
      expect(result.terms.getWeightEngine).toBe(4.5);
      expect(result.terms.getWeightControls).toBe(3);
      expect(result.terms.getWeightFuel).toBe(5);
      // 2x CLMediumPulseLaser (4t) + 2x CLERMediumLaser (2t) + 1x Small Laser (0.5t) = 6.5t
      expect(result.terms.getWeightWeapon).toBe(6.5);
      expect(result.used).toBe(24.5);
      expect(result.remaining).toBe(0.5);
    });

    it('computes ConventionalFighter mass using ConvFighter fuel rate (160 pts/t) and ICE power amp', () => {
      const { state } = loadCatalogAerospaceState(
        'Bluehawk Combat Support Fighter MSF-42.json',
      );
      const result = computeAerospaceEditorMass(state);

      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.verifier).toBe('TestAero');
      // 480 fuel points / 160 pts/ton (ConvFighter.java:94-96) = 3.0t
      expect(result.terms.getWeightFuel).toBe(3);
      expect(result.used).toBe(50);
      expect(result.remaining).toBe(0);
    });

    it('preserves source-only VSTOL on ConventionalFighter when supplied', () => {
      const { state } = loadCatalogAerospaceState(
        'Bluehawk Combat Support Fighter MSF-42.json',
      );
      const result = computeAerospaceEditorMass(state, {
        sourceOnly: { vstol: true },
      });

      expect(result.available).toBe(true);
      if (!result.available) return;
      // ceilHalf(0.05 * 50) = 2.5t (TestAero.java:473-480)
      expect(result.terms.getWeightMisc).toBe(2.5);
      expect(result.used).toBe(52.5);
      expect(result.remaining).toBe(-2.5);
    });
  });

  describe('live store edits take effect immediately', () => {
    it('reflects addEquipment, removeEquipment, thrust, engine type, heat sinks, fuel, cockpit, and arc armor edits on Ahab AHB-443', () => {
      const { state } = loadCatalogAerospaceState('Ahab AHB-443.json');
      const store = createAerospaceStore(state);

      // Add a 1t Medium Laser -> 91.0t used, -1.0t free (overweight)
      store
        .getState()
        .addEquipment(
          makeTestEquipment('medium-laser', 'Medium Laser', 1),
          AerospaceLocation.NOSE,
        );
      const afterAdd = computeAerospaceEditorMass(store.getState());
      expect(afterAdd.available).toBe(true);
      if (!afterAdd.available) return;
      expect(afterAdd.used).toBe(91);
      expect(afterAdd.remaining).toBe(-1);

      // Remove one LRM-20 (-10t) -> 81.0t used, 9.0t free
      const lrm = store
        .getState()
        .equipment.find((m) => m.equipmentId === 'lrm-20');
      expect(lrm).toBeDefined();
      store.getState().removeEquipment(lrm!.id);
      const afterRemove = computeAerospaceEditorMass(store.getState());
      expect(afterRemove.available).toBe(true);
      if (!afterRemove.available) return;
      expect(afterRemove.used).toBe(81);
      expect(afterRemove.remaining).toBe(9);

      // Switch primary aerospaceEngineType to XL (270 XL = 7.5t vs 14.5t Fusion -> -7t)
      store.getState().setAerospaceEngineType(AerospaceEngineType.XL);
      const afterXl = computeAerospaceEditorMass(store.getState());
      expect(afterXl.available).toBe(true);
      if (!afterXl.available) return;
      expect(afterXl.terms.getWeightEngine).toBe(7.5);
      expect(afterXl.used).toBe(74);
      expect(afterXl.remaining).toBe(16);

      // Increase safeThrust 5 -> 6 (rating 360 XL = 16.5t -> +9t)
      store.getState().setSafeThrust(6);
      const afterThrust = computeAerospaceEditorMass(store.getState());
      expect(afterThrust.available).toBe(true);
      if (!afterThrust.available) return;
      expect(afterThrust.terms.getWeightEngine).toBe(16.5);
      expect(afterThrust.used).toBe(83);

      // Increase heat sinks 14 -> 20 (+6t)
      store.getState().setHeatSinks(20);
      const afterHeat = computeAerospaceEditorMass(store.getState());
      expect(afterHeat.available).toBe(true);
      if (!afterHeat.available) return;
      expect(afterHeat.terms.getWeightHeatSinks).toBe(10);
      expect(afterHeat.used).toBe(89);

      // Increase fuelTons 5 -> 7.5 (+2.5t)
      store.getState().setFuelTons(7.5);
      const afterFuel = computeAerospaceEditorMass(store.getState());
      expect(afterFuel.available).toBe(true);
      if (!afterFuel.available) return;
      expect(afterFuel.terms.getWeightFuel).toBe(7.5);
      expect(afterFuel.used).toBe(91.5);

      // Switch cockpit Standard (3t) -> Small (2t) (-1t)
      store.getState().setCockpitType(AerospaceCockpitType.SMALL);
      const afterCockpit = computeAerospaceEditorMass(store.getState());
      expect(afterCockpit.available).toBe(true);
      if (!afterCockpit.available) return;
      expect(afterCockpit.terms.getWeightControls).toBe(2);
      expect(afterCockpit.used).toBe(90.5);

      // Increase Nose armor by +16 pts without raising paid armorTonnage:
      // TestAero.java:1108 charges paid armorTonnage (15.5t), while allocatedWeight rises to 16.5t.
      const currentNose =
        store.getState().armorAllocation[AerospaceLocation.NOSE];
      store.getState().setArcArmor(AerospaceLocation.NOSE, currentNose + 16);
      const afterArcOnly = computeAerospaceEditorMass(store.getState());
      expect(afterArcOnly.available).toBe(true);
      if (!afterArcOnly.available) return;
      expect(afterArcOnly.terms.getWeightArmor).toBe(15.5);
      expect(afterArcOnly.used).toBe(90.5);
      expect(resolveAerospaceSourceArmor(afterArcOnly.document)).toMatchObject({
        supported: true,
        weight: 15.5,
        allocatedWeight: 16.5,
        allocatedPoints: 264,
        limits: { availablePoints: 248 },
      });

      // Raising paid armorTonnage (+1t) charges 16.5t immediately
      store.getState().setArmorTonnage(16.5);
      const afterArmor = computeAerospaceEditorMass(store.getState());
      expect(afterArmor.available).toBe(true);
      if (!afterArmor.available) return;
      expect(afterArmor.terms.getWeightArmor).toBe(16.5);
      expect(afterArmor.used).toBe(91.5);
    });

    it('switches immediately from patchwork to uniform armor when setArmorType is called on Nanook', () => {
      const { state } = loadCatalogAerospaceState(
        "Sangihe Shrike-Thrush 'Nanook'.json",
      );
      const store = createAerospaceStore(state);
      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_CLAN);

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(true);
      if (!result.available) return;
      expect(result.terms.getWeightAllocatedArmor).toBeUndefined();
      // Paid armorTonnage stays 5.5t until edited, while allocated weight drops to 4.5t (86 / 19.2)
      expect(result.terms.getWeightArmor).toBe(5.5);
      expect(result.used).toBe(24.5);
      expect(resolveAerospaceSourceArmor(result.document)).toMatchObject({
        supported: true,
        weight: 5.5,
        allocatedWeight: 4.5,
        limits: { availablePoints: 105 },
      });

      store.getState().setArmorTonnage(4.5);
      const trimmed = computeAerospaceEditorMass(store.getState());
      expect(trimmed.available).toBe(true);
      if (!trimmed.available) return;
      expect(trimmed.terms.getWeightArmor).toBe(4.5);
      expect(trimmed.used).toBe(23.5);
    });

    it('preserves source-only armor code while unedited and overrides immediately when setArmorType changes', () => {
      const { state } = loadCatalogAerospaceState('Ahab AHB-443b.json');
      const store = createAerospaceStore(state);
      const sourceOnly: AerospaceEditorSourceOnlyFacts = {
        armorTypeCode: 19, // T_ARMOR_ALUM (IS Ferro-Aluminum, 17.92 pts/t)
        armorTechLevel: 1,
        baselineArmorType: state.armorType,
      };

      const unedited = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(unedited.available).toBe(true);
      if (!unedited.available) return;
      // 277 pts / 17.92 = 15.4576 -> 15.5t -> exact 90.0t
      expect(unedited.terms.getWeightArmor).toBe(15.5);
      expect(unedited.used).toBe(90);
      expect(unedited.remaining).toBe(0);

      // Edit armor type in store -> active store armor code overrides stale sourceOnly immediately,
      // while paid armorTonnage stays 15.5t (allocatedWeight = 14.0t, availablePoints = 307).
      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
      const edited = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(edited.available).toBe(true);
      if (!edited.available) return;
      expect(edited.document.armorType).toBe(20);
      expect(edited.terms.getWeightArmor).toBe(15.5);
      expect(edited.used).toBe(90);
      expect(resolveAerospaceSourceArmor(edited.document)).toMatchObject({
        supported: true,
        weight: 15.5,
        allocatedWeight: 14,
        limits: { availablePoints: 307 },
      });

      // Trimming paid armorTonnage to 14.0t frees 1.5t -> 88.5t used, 1.5t free
      store.getState().setArmorTonnage(14);
      const trimmed = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(trimmed.available).toBe(true);
      if (!trimmed.available) return;
      expect(trimmed.terms.getWeightArmor).toBe(14);
      expect(trimmed.used).toBe(88.5);
      expect(trimmed.remaining).toBe(1.5);
    });
  });

  it('reports the displayed balance after rounding the two operands without replacing design inputs', () => {
    const { state } = loadCatalogAerospaceState('Ahab AHB-443b.json');
    const result = computeAerospaceEditorMass({ ...state, tonnage: 90.004 });
    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.document.tonnage).toBe(90.004);
    expect(result.remaining).toBe(0);
  });

  describe('FixedWingSupport support and explicit missing-input gaps', () => {
    it('uses stock KC-6 ratings and reports missing ratings or transporters independently', () => {
      const { state } = loadCatalogAerospaceState(
        'King Karnov Transport KC-6.json',
      );
      expect(computeAerospaceEditorMass(state)).toMatchObject({
        available: true,
        used: 200,
        remaining: 0,
      });
      const result = computeAerospaceEditorMass({
        ...state,
        structuralTechRating: undefined,
        engineTechRating: undefined,
        armorTechRating: undefined,
      });

      expect(result.available).toBe(false);
      if (result.available) return;

      expect(result.verifier).toBe('TestSupportVehicle');
      expect(result.status).toBe('incomplete');
      const codes = result.gaps.map((g) => g.code);
      expect(codes).toContain('missing-fws-structural-tech-rating');
      expect(codes).toContain('missing-fws-engine-tech-rating');
      expect(codes).toContain('missing-fws-armor-tech-rating');
      expect(codes).not.toContain('lossy-transport-bays');

      const withoutTransporters = computeAerospaceEditorMass({
        ...state,
        transporters: undefined,
      });
      expect(withoutTransporters.available).toBe(false);
      if (withoutTransporters.available) return;
      expect(withoutTransporters.gaps.map((g) => g.code)).toContain(
        'lossy-transport-bays',
      );
    });

    it('computes exact live FWS mass when current typed state supplies all required inputs (unarmored, no bays) and updates on edits', () => {
      const base = createDefaultAerospaceState({
        name: 'Custom Scout FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceStore(base);
      store.getState().setSupportRating('barRating', 6);
      store.getState().setSupportRating('structuralTechRating', 3);
      store.getState().setSupportRating('engineTechRating', 3);
      store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
      store.getState().setSafeThrust(4);
      store.getState().setFuelPoints(100); // 20 kg per point at support engine tech D

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.verifier).toBe('TestSupportVehicle');
      // 50t medium FWS, struct D(3) = 5t, fusion thrust 4 D(3) = 10t, fuel 100pts * 20kg = 2t, armor 0t
      expect(result.terms.getWeightStructure).toBe(5);
      expect(result.terms.getWeightEngine).toBe(10);
      expect(result.terms.getFuelTonnage).toBe(2);
      expect(result.terms.getWeightArmor).toBe(0);
      expect(result.used).toBe(17);
      expect(result.remaining).toBe(33);

      // Edit: add Medium Laser (1t weapon + 3 heat-neutral heat sinks; support vehicles get 0 free heat sinks) -> +4t
      store
        .getState()
        .addEquipment(
          makeTestEquipment('medium-laser', 'Medium Laser', 1),
          AerospaceLocation.NOSE,
        );
      const afterLaser = computeAerospaceEditorMass(store.getState());
      expect(afterLaser.available).toBe(true);
      if (!afterLaser.available) return;
      expect(afterLaser.terms.getWeightWeapon).toBe(1);
      expect(afterLaser.terms.getWeightHeatSinks).toBe(3);
      expect(afterLaser.used).toBe(21);
      expect(afterLaser.remaining).toBe(29);

      // Edit: adding armor points without armorTechRating honestly flags missing armorTechRating
      store.getState().setArcArmor(AerospaceLocation.NOSE, 10);
      const afterArmor = computeAerospaceEditorMass(store.getState());
      expect(afterArmor.available).toBe(false);
      if (afterArmor.available) return;
      expect(afterArmor.gaps.map((g) => g.code)).toContain(
        'missing-fws-armor-tech-rating',
      );
    });

    it('computes exact 200.0t on King Karnov KC-6 with live typed ratings or sourceOnly fallback', () => {
      const { definition, state } = loadCatalogAerospaceState(
        'King Karnov Transport KC-6.json',
      );
      const liveStore = createAerospaceStore(state);
      liveStore.getState().setSupportRating('structuralTechRating', 3);
      liveStore.getState().setSupportRating('engineTechRating', 3);
      liveStore.getState().setSupportRating('armorTechRating', 3);

      const liveResult = computeAerospaceEditorMass(liveStore.getState());
      expect(liveResult.available).toBe(true);
      if (!liveResult.available) return;
      expect(liveResult.verifier).toBe('TestSupportVehicle');
      expect(liveResult.used).toBe(200);
      expect(liveResult.remaining).toBe(0);

      const sparseStore = createAerospaceStore({
        ...state,
        armorTechRating: undefined,
        transporters: undefined,
      });
      sparseStore.getState().setSupportRating('structuralTechRating', 3);
      sparseStore.getState().setSupportRating('engineTechRating', 3);

      const fallbackResult = computeAerospaceEditorMass(
        sparseStore.getState(),
        {
          sourceOnly: {
            armorTechRating: 3,
            transporters: definition.transporters,
            baselineBayCount: sparseStore.getState().bays?.length ?? 0,
          },
        },
      );
      expect(fallbackResult.available).toBe(true);
      if (!fallbackResult.available) return;
      expect(fallbackResult.verifier).toBe('TestSupportVehicle');
      expect(fallbackResult.used).toBe(200);
      expect(fallbackResult.remaining).toBe(0);
    });

    it.each([
      [59.25, 199.75, 0.25],
      [59.501, 200, 0],
      [59.505, 200.01, -0.01],
      [59.99, 200.49, -0.49],
    ])(
      'retains %s t of cargo without an extra half-ton charge',
      (cargo, charged, remaining) => {
        const { state } = loadCatalogAerospaceState(
          'King Karnov Transport KC-6.json',
        );
        const result = computeAerospaceEditorMass({
          ...state,
          structuralTechRating: 3,
          engineTechRating: 3,
          armorTechRating: 3,
          transporters: ['cargobay:' + cargo + ':1:1::-1:0'],
          bays: state.bays?.map((bay) => ({ ...bay, capacity: cargo })),
        });
        if (!result.available) throw new Error(result.reason);
        expect(result.terms.getWeightCarryingSpace).toBeCloseTo(cargo, 10);
        expect(result.exact).toBeCloseTo(140.5 + cargo, 10);
        expect(result.used).toBe(charged);
        expect(result.remaining).toBe(remaining);
      },
    );

    it('flags missing baseChassisFireConWeight on Omni FWS when absent', () => {
      const base = createDefaultAerospaceState({
        name: 'Omni FWS',
        tonnage: 100,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceStore(base);
      store.getState().setIsOmni(true);
      store.getState().setSupportRating('barRating', 10);
      store.getState().setSupportRating('structuralTechRating', 4);
      store.getState().setSupportRating('engineTechRating', 4);

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.gaps.map((g) => g.code)).toContain(
        'missing-fws-omni-fire-control',
      );
    });

    it.each([
      [0.013, 4.999, 0],
      [0.009, 4.995, 0.004],
      [0.0124, 4.999, 0],
      [0.0134, 5, -0.001],
      [0.014, 5, -0.001],
      [0.018, 5.004, -0.005],
    ])(
      'measures <5 t Boomerang Spotter Plane (4.999 t) in whole kg at cargo %s t -> used %s t, remaining %s t',
      (cargo, expectedUsed, expectedRemaining) => {
        // Pinned MegaMek 48fcb2f64: EntityWeightClass.java:76, RoundWeight.java:84-88,
        // TestSupportVehicle.java:756-765, FixedWingSupport.java:57,131-133.
        const { state } = loadCatalogAerospaceState(
          'Boomerang Spotter Plane.json',
        );
        const result = computeAerospaceEditorMass({
          ...state,
          structuralTechRating: 3,
          engineTechRating: 3,
          armorTechRating: 3,
          transporters: [
            'ejectionseats:1.0:0:-1::-1:0',
            `cargobay:${cargo}:1:2::-1:0`,
          ],
          bays: undefined,
        });
        expect(result.available).toBe(true);
        if (!result.available) return;
        expect(result.verifier).toBe('TestSupportVehicle');
        expect(result.used).toBe(expectedUsed);
        expect(result.remaining).toBe(expectedRemaining);
      },
    );
  });

  describe('SmallCraft quarters/transporter gaps and source-only preservation', () => {
    it('refuses to fabricate quarters mass on Astrolux Staryacht without source transporters, preserving independent partial terms', () => {
      const { state } = loadCatalogAerospaceState(
        "'Astrolux' Staryacht LC-100.json",
      );
      const result = computeAerospaceEditorMass({
        ...state,
        transporters: undefined,
      });

      expect(result.available).toBe(false);
      if (result.available) return;

      expect(result.verifier).toBe('TestSmallCraft');
      expect(result.status).toBe('incomplete');
      expect(result.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
      expect(result.gaps.map((g) => g.code)).toContain('lossy-transport-bays');
      // Independent hull terms remain available, while gap-affected terms are excluded
      expect(result.terms?.getWeightEngine).toBe(65);
      expect(result.terms?.getWeightArmor).toBe(5);
      expect(result.terms?.getWeightQuarters).toBeUndefined();
      expect(result.terms?.getWeightCarryingSpace).toBeUndefined();
    });

    it('computes exact 200.0t on fully loaded Astrolux Staryacht directly from live state and invalidates quarters on crew edit', () => {
      const { state } = loadCatalogAerospaceState(
        "'Astrolux' Staryacht LC-100.json",
      );
      const store = createAerospaceStore(state);

      const unedited = computeAerospaceEditorMass(store.getState());
      expect(unedited.available).toBe(true);
      if (!unedited.available) return;
      expect(unedited.verifier).toBe('TestSmallCraft');
      expect(unedited.terms.getWeightQuarters).toBe(94);
      expect(unedited.terms.getWeightCarryingSpace).toBe(6);
      expect(unedited.used).toBe(200);
      expect(unedited.remaining).toBe(0);

      store.getState().setHeatSinks(10);
      const afterHeat = computeAerospaceEditorMass(store.getState());
      expect(afterHeat.available).toBe(true);
      if (!afterHeat.available) return;
      expect(afterHeat.used).toBeGreaterThan(200);

      store.getState().setCrew({
        crew: 5,
        passengers: 2,
        marines: 0,
        quartersTons: 31,
      });
      const afterCrewEdit = computeAerospaceEditorMass(store.getState());
      expect(afterCrewEdit.available).toBe(false);
      if (afterCrewEdit.available) return;
      expect(afterCrewEdit.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
    });

    it('computes exact 200.0t on Astrolux Staryacht with sourceOnly transporters when live transporters are absent and invalidates quarters if crew is edited', () => {
      const { definition, state } = loadCatalogAerospaceState(
        "'Astrolux' Staryacht LC-100.json",
      );
      const store = createAerospaceStore({
        ...state,
        transporters: undefined,
        lifeBoats: undefined,
        escapePods: undefined,
      });
      const sourceOnly: AerospaceEditorSourceOnlyFacts = {
        transporters: definition.transporters,
        lifeBoat: definition.lifeBoats ?? 0,
        escapePod: definition.escapePods ?? 0,
        baselineCrew: state.crew
          ? {
              crew: state.crew.crew,
              passengers: state.crew.passengers,
              marines: state.crew.marines,
            }
          : null,
        baselineBayCount: state.bays?.length ?? 0,
      };

      const unedited = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(unedited.available).toBe(true);
      if (!unedited.available) return;
      expect(unedited.verifier).toBe('TestSmallCraft');
      expect(unedited.terms.getWeightQuarters).toBe(94);
      expect(unedited.terms.getWeightCarryingSpace).toBe(6);
      expect(unedited.used).toBe(200);
      expect(unedited.remaining).toBe(0);

      // Editing heat sinks updates immediately while keeping unedited quarters
      store.getState().setHeatSinks(10);
      const afterHeat = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(afterHeat.available).toBe(true);
      if (!afterHeat.available) return;
      expect(afterHeat.used).toBeGreaterThan(200);

      // Editing crew invalidates stale sourceOnly quarters immediately
      store.getState().setCrew({
        crew: 5,
        passengers: 2,
        marines: 0,
        quartersTons: 31,
      });
      const afterCrewEdit = computeAerospaceEditorMass(store.getState(), {
        sourceOnly,
      });
      expect(afterCrewEdit.available).toBe(false);
      if (afterCrewEdit.available) return;
      expect(afterCrewEdit.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
    });
  });

  describe('unfinished and unsupported designs fail honestly', () => {
    it('marks an ASF with safeThrust <= 2 as incomplete instead of inventing 0t engine mass', () => {
      const base = createDefaultAerospaceState({
        name: 'Unfinished Fighter',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      const store = createAerospaceStore(base);
      store.getState().setSafeThrust(2);

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.status).toBe('incomplete');
      expect(result.terms?.getWeightEngine).toBeUndefined();
    });

    it('marks Mixed tech with unknown chassisTechBase as incomplete instead of assuming Inner Sphere', () => {
      const base = createDefaultAerospaceState({
        name: 'Mixed Unknown',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      const result = computeAerospaceEditorMass({
        ...base,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: undefined,
      });
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.gaps.map((g) => g.code)).toContain(
        'unknown-mixed-chassis-tech-base',
      );
    });

    it('surfaces unresolved equipment tokens as unsupported without inventing 1t per item', () => {
      const base = createDefaultAerospaceState({
        name: 'Unknown Gear Fighter',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      const store = createAerospaceStore(base);
      store
        .getState()
        .addEquipment(
          makeTestEquipment('nonexistent-plasma-cannon-999', 'Unknown Gun', 99),
          AerospaceLocation.NOSE,
        );

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.status).toBe('unsupported');
      expect(result.unresolved).toContain('nonexistent-plasma-cannon-999');
      expect(result.terms?.getWeightEngine).toBeDefined();
    });

    it('preserves asymmetric RIGHT_WING vs LEFT_WING patchwork armor ordering (BLKAeroSpaceFighterFile.java:181-184)', () => {
      const base = createDefaultAerospaceState({
        name: 'Asymmetric Patchwork',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      // Right Wing: 32 pts Hardened (code 4, 8 pts/t) = 4.0t; Left Wing: 0 pts Standard (code 0, 16 pts/t) = 0t.
      // Swapping RIGHT_WING and LEFT_WING would weigh 32 pts as Standard (2.0t instead of 4.0t).
      const result = computeAerospaceEditorMass({
        ...base,
        armorTypeByArc: { NOSE: 0, RIGHT_WING: 4, LEFT_WING: 0, AFT: 0 },
        armorAllocation: {
          [AerospaceLocation.NOSE]: 0,
          [AerospaceLocation.RIGHT_WING]: 32,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      });
      expect(result.available).toBe(true);
      if (!result.available) return;
      expect(result.terms.getWeightAllocatedArmor).toBe(4);
    });

    it('switches immediately from XL to Fusion when setAerospaceEngineType(FUSION) is called on a loaded XL fighter', () => {
      const { state } = loadCatalogAerospaceState('Avar Prime.json');
      const store = createAerospaceStore(state);
      const before = computeAerospaceEditorMass(store.getState());
      expect(before.available).toBe(true);
      if (!before.available) return;

      store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
      const after = computeAerospaceEditorMass(store.getState());
      expect(after.available).toBe(true);
      if (!after.available) return;
      // Standard Fusion weighs ~2x XL Fusion at the same rating
      expect(after.terms.getWeightEngine).toBeGreaterThan(
        before.terms.getWeightEngine,
      );
    });

    it('handles consistent legacy EngineType.LIGHT and EngineType.XXL without losing exact engine identity', () => {
      const { state } = loadCatalogAerospaceState('Ahab AHB-443.json');
      const store = createAerospaceStore(state);
      store.getState().setEngineType(EngineType.LIGHT);

      const result = computeAerospaceEditorMass(store.getState());
      expect(result.available).toBe(true);
      if (!result.available) return;
      // 270 Light Engine = ceilHalf(14.5 * 0.75 = 10.875) = 11.0t (3.5t saved vs 14.5t Fusion)
      expect(result.terms.getWeightEngine).toBe(11);
      expect(result.used).toBe(86.5);
      expect(result.remaining).toBe(3.5);
    });
  });
});
