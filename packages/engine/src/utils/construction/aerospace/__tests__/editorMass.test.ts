import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { loadCatalogAerospaceState } from '@/utils/construction/aerospace/__tests__/editorMass.test-helpers';

import { computeAerospaceEditorMass } from '../editorMass';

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
  });

  describe('unfinished and unsupported designs fail honestly', () => {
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
  });
});
