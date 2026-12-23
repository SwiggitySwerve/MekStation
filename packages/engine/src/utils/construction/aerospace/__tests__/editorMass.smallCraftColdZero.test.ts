/**
 * Save and cold-reopen proof for Small Craft explicit empty `transporters: []`
 * vs absent `transporters: undefined` vs present non-quarters transporters and
 * edited crew across the `<= 25 t` and `> 25 t` boundaries. The SQLite library
 * and store crew-edit cases are in
 * `useAerospaceStore.editorMass.smallCraftColdZero.test.ts`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestSmallCraft.java:69` (`MINIMUM_CREW_AND_QUARTERS_THRESHOLD_TONS = 25.0`)
 * - `TestSmallCraft.java:340-342` (`requiresMinimumCrewAndQuarters`)
 * - `TestSmallCraft.java:775-813` (`correctCrew` exemption `<= 25 t`, requirement `> 25 t`)
 * - `TestSmallCraft.java:837-855` (`calculateWeightExact`)
 * - `TestAero.java:1166-1174` (`getWeightQuarters`)
 * - `BLKSmallCraftFile.java:77-100,195` & `BLKFile.java:858-878,1547-1580`
 *
 * Pinned MegaMekLab (`62bf19360382049e2e6a1e8f24e859e27bdc5878`):
 * - `AeroUtil.java:314-345,361-366` (`removeQuarters` for `<= 25 t`)
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { TechBase } from '@/types/enums/TechBase';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import {
  loadCanonicalDefinition,
  loadCanonicalState,
  saveAndColdReopen,
} from '@/utils/construction/aerospace/__tests__/editorMass.smallCraftColdZero.test-helpers';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

import { computeAerospaceEditorMass } from '../editorMass';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

describe('Small Craft explicit empty transporters vs absent facts across save and cold reopen', () => {
  it('preserves explicit [] on exact 25t boundary while keeping >25t (25.5t, 30t, 200t) honestly incomplete across save and cold reopen', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-boundary',
    );

    // Exact 25t boundary: explicit [] stays available (0t quarters) after cold reopen
    const at25: AerospaceState = {
      ...escapePod,
      tonnage: 25,
      bays: [],
      transporters: [],
    };
    const at25Live = computeAerospaceEditorMass(at25);
    expect(at25Live.available).toBe(true);
    const at25Reopen = await saveAndColdReopen(at25, 'custom-sc-25t-empty');
    expect(at25Reopen.savedJson.transporters).toEqual([]);
    expect(at25Reopen.reopened.transporters).toEqual([]);
    const at25Mass = computeAerospaceEditorMass(at25Reopen.reopened);
    expect(at25Mass.available).toBe(true);
    if (at25Live.available && at25Mass.available) {
      expect(at25Mass.terms.getWeightQuarters).toBe(0);
      expect(at25Mass.terms.getWeightCarryingSpace).toBe(0);
      expect(at25Mass.exact).toBe(at25Live.exact);
    }

    // Above 25t (25.5t, 30t, 200t): explicit [] survives save/reopen as data but mass stays honestly incomplete
    for (const tonnage of [25.5, 30, 200]) {
      const above: AerospaceState = {
        ...escapePod,
        tonnage,
        bays: [],
        transporters: [],
      };
      const live = computeAerospaceEditorMass(above);
      expect(live.available).toBe(false);
      if (!live.available) {
        expect(live.status).toBe('incomplete');
        expect(live.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(live.terms?.getWeightQuarters).toBeUndefined();
      }

      const { savedJson, reopened } = await saveAndColdReopen(
        above,
        `custom-sc-${tonnage}t-empty`,
      );
      expect(Object.hasOwn(savedJson, 'transporters')).toBe(true);
      expect(savedJson.transporters).toEqual([]);
      expect(reopened.transporters).toEqual([]);

      const cold = computeAerospaceEditorMass(reopened);
      expect(cold.available).toBe(false);
      if (!cold.available) {
        expect(cold.status).toBe('incomplete');
        expect(cold.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(cold.terms?.getWeightQuarters).toBeUndefined();
      }
    }

    // Editing tonnage 25 -> 30 -> save -> reopen -> 25 retains explicit [] without data loss
    const bumpedTo30 = await saveAndColdReopen(
      { ...at25, tonnage: 30 },
      'custom-sc-25-to-30',
    );
    expect(bumpedTo30.reopened.transporters).toEqual([]);
    const restoredTo25 = computeAerospaceEditorMass({
      ...bumpedTo30.reopened,
      tonnage: 25,
    });
    expect(restoredTo25.available).toBe(true);
    if (restoredTo25.available) {
      expect(restoredTo25.terms.getWeightQuarters).toBe(0);
    }
  });

  it('keeps absent transporters omitted on save and undefined on cold reopen for <=25t, >25t, and new Small Craft', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-absent-rt',
    );

    const absentCases: readonly {
      readonly label: string;
      readonly state: AerospaceState;
      readonly expectLossyBays: boolean;
    }[] = [
      {
        label: '5t bayless absent',
        state: { ...escapePod, bays: [], transporters: undefined },
        expectLossyBays: false,
      },
      {
        label: '5t with bay absent',
        state: { ...escapePod, transporters: undefined },
        expectLossyBays: true,
      },
      {
        label: '25t bayless absent',
        state: { ...escapePod, tonnage: 25, bays: [], transporters: undefined },
        expectLossyBays: false,
      },
      {
        label: '25.5t bayless absent',
        state: {
          ...escapePod,
          tonnage: 25.5,
          bays: [],
          transporters: undefined,
        },
        expectLossyBays: false,
      },
      {
        label: 'new default 5t Small Craft',
        state: createDefaultAerospaceState({
          name: 'New Pod',
          tonnage: 5,
          techBase: TechBase.INNER_SPHERE,
          isSmallCraft: true,
        }),
        expectLossyBays: false,
      },
    ];

    for (const testCase of absentCases) {
      const { savedJson, reopened } = await saveAndColdReopen(
        testCase.state,
        `custom-${testCase.label.replace(/[^a-z0-9]+/gi, '-')}`,
      );
      expect(Object.hasOwn(savedJson, 'transporters')).toBe(false);
      expect(Object.hasOwn(reopened, 'transporters')).toBe(false);
      expect(reopened.transporters).toBeUndefined();

      for (const candidate of [testCase.state, reopened]) {
        const mass = computeAerospaceEditorMass(candidate);
        expect(mass.available).toBe(false);
        if (!mass.available) {
          expect(mass.status).toBe('incomplete');
          const codes = mass.gaps.map((g) => g.code);
          expect(codes).toContain('missing-small-craft-quarters');
          if (testCase.expectLossyBays) {
            expect(codes).toContain('lossy-transport-bays');
          }
          expect(mass.terms?.getWeightQuarters).toBeUndefined();
        }
      }
    }
  });

  it('keeps bay mismatch with explicit [] honest across save and cold reopen on <=25t and >25t', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-bay-mismatch',
    );
    const cargoBay = [
      { type: BayType.CARGO, capacity: 1.0, doors: 0, bayNumber: 1 },
    ];

    const smallMismatch: AerospaceState = {
      ...escapePod,
      tonnage: 5,
      bays: cargoBay,
      transporters: [],
    };
    const smallReopened = await saveAndColdReopen(
      smallMismatch,
      'custom-sc-5t-mismatch',
    );
    expect(smallReopened.reopened.transporters).toEqual([]);
    for (const candidate of [smallMismatch, smallReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toEqual(['lossy-transport-bays']);
        expect(mass.terms?.getWeightQuarters).toBe(0);
        expect(mass.terms?.getWeightCarryingSpace).toBeUndefined();
      }
    }

    const largeMismatch: AerospaceState = {
      ...escapePod,
      tonnage: 50,
      bays: cargoBay,
      transporters: [],
    };
    const largeReopened = await saveAndColdReopen(
      largeMismatch,
      'custom-sc-50t-mismatch',
    );
    expect(largeReopened.reopened.transporters).toEqual([]);
    for (const candidate of [largeMismatch, largeReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toEqual(
          expect.arrayContaining([
            'lossy-transport-bays',
            'missing-small-craft-quarters',
          ]),
        );
        expect(mass.terms?.getWeightQuarters).toBeUndefined();
        expect(mass.terms?.getWeightCarryingSpace).toBeUndefined();
      }
    }
  });

  it('preserves invalid-state guards and leaves non-SmallCraft aerospace subtypes untouched', async () => {
    const escapeDef = await loadCanonicalDefinition(
      'Escape Pod.json',
      'escape-pod-invalid-guards',
    );

    // Invalid transporter arrays on Small Craft must stay undefined, never coerced to explicit []
    for (const badTransporters of [
      [''],
      ['', ''],
      [123 as unknown as string],
      null as unknown as string[],
      'cargobay:0.48:0:1::-1:0' as unknown as string[],
    ]) {
      const mapped = mapAerospaceDefinitionToState({
        ...escapeDef,
        transporters: badTransporters,
      });
      expect(mapped.transporters).toBeUndefined();
      const mass = computeAerospaceEditorMass({ ...mapped, bays: [] });
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
      }
    }

    // Explicit [] on non-SmallCraft aerospace definitions/states keeps existing omission behavior
    for (const [fileName, unitId] of [
      ['Ahab AHB-443.json', 'ahab-empty-t'],
      ['Bluehawk Combat Support Fighter MSF-42.json', 'bluehawk-empty-t'],
      ['King Karnov Transport KC-6.json', 'kc6-empty-t'],
    ] as const) {
      const def = await loadCanonicalDefinition(fileName, unitId);
      const mapped = mapAerospaceDefinitionToState({
        ...def,
        transporters: [],
      });
      expect(mapped.transporters).toBeUndefined();

      const saved = serializeCustomAerospaceState(
        { ...mapped, transporters: [] },
        {
          id: `custom-${unitId}`,
          chassis: mapped.chassis,
          variant: mapped.model,
          era: getSaveEra(mapped.year, undefined),
        },
      );
      expect(Object.hasOwn(saved, 'transporters')).toBe(false);
    }
  });
});
