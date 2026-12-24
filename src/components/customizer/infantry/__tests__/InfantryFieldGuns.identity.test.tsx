/**
 * Per-instance field-gun row identity and single-assignment removal tests for
 * both infantry customizer views (`InfantryFieldGunsTab` and
 * `InfantryBuildTab` / `InfantryFieldGunsSection`).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKInfantryFile.java:229-230` (`loadEquipment(..., LOC_FIELD_GUNS)`)
 * - `ConvInfantry.java:2059-2068` (`originalFieldWeapons` / `isFieldWeapon`)
 * - `TestInfantry.java:276-299,361-363,657-658` (field weapons, crew, tonnage)
 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import * as useInfantryStoreModule from '@/stores/useInfantryStore';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { FIELD_GUN_CATALOG } from '@/utils/construction/infantry/fieldGuns';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { formatTons } from '@/utils/formatting';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { InfantryBuildTab } from '../InfantryBuildTab';
import { InfantryCustomizer } from '../InfantryCustomizer';
import { InfantryFieldGunsTab } from '../InfantryFieldGunsTab';

const INFANTRY_DIR = 'public/data/units/infantry';

function loadCatalogState(filename: string): InfantryState {
  const doc: IUnitContract = UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

function saveUnit(state: InfantryState): IUnitContract {
  return UnitContract.parse(
    JSON.parse(
      JSON.stringify(
        serializeCustomSmallUnitState(state, {
          id: `custom-${state.id}`,
          chassis: state.chassis,
          variant: state.model,
          era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
        }),
      ),
    ),
  );
}

type ViewKind = 'fieldGunsTab' | 'buildTab';

const VIEWS: readonly { readonly kind: ViewKind; readonly label: string }[] = [
  { kind: 'fieldGunsTab', label: 'InfantryFieldGunsTab' },
  { kind: 'buildTab', label: 'InfantryBuildTab (InfantryFieldGunsSection)' },
];

function renderFieldGunView(
  kind: ViewKind,
  store: ReturnType<typeof createInfantryStore>,
  readOnly = false,
) {
  return render(
    <InfantryStoreContext.Provider value={store}>
      {kind === 'fieldGunsTab' ? (
        <InfantryFieldGunsTab readOnly={readOnly} />
      ) : (
        <InfantryBuildTab readOnly={readOnly} />
      )}
    </InfantryStoreContext.Provider>,
  );
}

/**
 * The build tab has no weight readout of its own: mounts the editor on the
 * same store and returns the Transport Wt cell of its statistics strip.
 */
function renderTransportWeightCell(
  store: ReturnType<typeof createInfantryStore>,
): HTMLElement {
  const { container } = render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryCustomizer store={store} initialTab="platoon" />
    </CustomizerConfirmationProvider>,
  );
  return within(container).getByText('Transport Wt')
    .parentElement as HTMLElement;
}

function getFieldGunsPanel(): HTMLElement {
  const heading = screen.getByRole('heading', { name: 'Field Guns' });
  const panel = heading.closest('section');
  if (!panel) throw new Error('Missing Field Guns panel container');
  return panel;
}

function getFieldGunRemoveButtons(): HTMLButtonElement[] {
  return within(getFieldGunsPanel()).queryAllByRole('button', {
    name: 'Remove',
  }) as HTMLButtonElement[];
}

function getAddFieldGunSelect(): HTMLSelectElement {
  const panel = getFieldGunsPanel();
  const select = panel.querySelector('select');
  if (!select) throw new Error('Missing Add Field Gun select');
  return select;
}

function fieldGunEquipmentRows(state: InfantryState) {
  return resolveEffectiveInfantryFacts(state).equipment.filter(
    (row) => row.location === 'FIELD_GUNS',
  );
}

function duplicateKeyErrors(consoleSpy: jest.SpyInstance): string[] {
  return consoleSpy.mock.calls
    .map((args) => args.map(String).join(' '))
    .filter((msg) => /same key|unique "key" prop/i.test(msg));
}

describe.each(VIEWS)(
  '$label — per-instance field gun identity and removal',
  ({ kind }) => {
    let consoleErrorSpy: jest.SpyInstance;

    beforeEach(() => {
      localStorage.clear();
      consoleErrorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
    });

    afterEach(() => {
      cleanup();
      consoleErrorSpy.mockRestore();
    });

    // Pinned MegaMek 48fcb2f64: BLKInfantryFile.java:229-230; TestInfantry.java:657-658.
    it('renders duplicate catalog AC/5 rows without duplicate keys, removes one selected row while retaining siblings and ammo, then clears ammo on final removal', () => {
      const store = createInfantryStore(
        loadCatalogState('clan-field-gun-point-motorized-ac5-basic.json'),
      );
      const initialIds = store.getState().fieldGuns.map((g) => g.assignmentId);
      expect(initialIds).toEqual(['inf-mount-1', 'inf-mount-3', 'inf-mount-5']);
      const initialWeight = computeInfantryStateCarryingWeight(
        store.getState(),
      );
      expect(initialWeight.available).toBe(true);
      if (!initialWeight.available) return;

      renderFieldGunView(kind, store);

      expect(duplicateKeyErrors(consoleErrorSpy)).toEqual([]);
      expect(getFieldGunRemoveButtons()).toHaveLength(3);
      const panel = getFieldGunsPanel();
      const firstRowNode = panel.querySelector(
        '[data-assignment-id="inf-mount-1"]',
      );
      const thirdRowNode = panel.querySelector(
        '[data-assignment-id="inf-mount-5"]',
      );
      expect(firstRowNode).not.toBeNull();
      expect(thirdRowNode).not.toBeNull();
      const crew = store
        .getState()
        .fieldGuns.reduce((sum, gun) => sum + gun.crewCount, 0);
      const { squadSize, numberOfSquads } = store.getState();
      expect(panel).toHaveTextContent(
        `Field gun crew: ${crew} of ${squadSize * numberOfSquads} troopers`,
      );

      const select = getAddFieldGunSelect();
      const ac5Option = select.querySelector(
        'option[value="ac5"]',
      ) as HTMLOptionElement;
      expect(ac5Option.disabled).toBe(true);

      // Remove the MIDDLE AC/5 (inf-mount-3): only that row disappears; siblings and ammo stay.
      fireEvent.click(getFieldGunRemoveButtons()[1]);

      expect(getFieldGunRemoveButtons()).toHaveLength(2);
      expect(
        panel.querySelector('[data-assignment-id="inf-mount-3"]'),
      ).toBeNull();
      expect(panel.querySelector('[data-assignment-id="inf-mount-1"]')).toBe(
        firstRowNode,
      );
      expect(panel.querySelector('[data-assignment-id="inf-mount-5"]')).toBe(
        thirdRowNode,
      );
      expect(store.getState().fieldGuns.map((g) => g.assignmentId)).toEqual([
        'inf-mount-1',
        'inf-mount-5',
      ]);
      const afterFirstFG = fieldGunEquipmentRows(store.getState());
      expect(
        afterFirstFG.filter((r) => r.name === 'Autocannon/5'),
      ).toHaveLength(2);
      expect(
        afterFirstFG.filter((r) => r.name === 'IS Ammo AC/5'),
      ).toHaveLength(3);
      const afterFirstWeight = computeInfantryStateCarryingWeight(
        store.getState(),
      );
      expect(afterFirstWeight.available && afterFirstWeight.weightExact).toBe(
        initialWeight.weightExact - 8,
      );
      expect(calculateUnitBV(saveUnit(store.getState()))).toBe(
        store.getState().bvBreakdown!.final,
      );
      expect(ac5Option.disabled).toBe(true);

      // Remove the first remaining AC/5 (inf-mount-1): one sibling and all ammo still retained.
      fireEvent.click(getFieldGunRemoveButtons()[0]);

      expect(getFieldGunRemoveButtons()).toHaveLength(1);
      expect(panel.querySelector('[data-assignment-id="inf-mount-5"]')).toBe(
        thirdRowNode,
      );
      expect(store.getState().fieldGuns.map((g) => g.assignmentId)).toEqual([
        'inf-mount-5',
      ]);
      const afterSecondFG = fieldGunEquipmentRows(store.getState());
      expect(
        afterSecondFG.filter((r) => r.name === 'Autocannon/5'),
      ).toHaveLength(1);
      expect(
        afterSecondFG.filter((r) => r.name === 'IS Ammo AC/5'),
      ).toHaveLength(3);

      // Remove the final AC/5 (inf-mount-5): orphaned ammo is pruned, dropdown re-enables ac5.
      fireEvent.click(getFieldGunRemoveButtons()[0]);

      expect(getFieldGunRemoveButtons()).toHaveLength(0);
      expect(
        within(getFieldGunsPanel()).getByText('No field guns assigned.'),
      ).toBeInTheDocument();
      expect(store.getState().fieldGuns).toEqual([]);
      expect(fieldGunEquipmentRows(store.getState())).toEqual([]);
      expect(store.getState().bvBreakdown!.fieldGunBV).toBe(0);
      const savedZero = saveUnit(store.getState());
      expect(
        (savedZero.equipment ?? []).filter((r) => r.location === 'FIELD_GUNS'),
      ).toEqual([]);
      expect(calculateUnitBV(savedZero)).toBe(
        store.getState().bvBreakdown!.final,
      );
      expect(ac5Option.disabled).toBe(false);
    });

    // Pinned MegaMek 48fcb2f64: ConvInfantry.java:2059-2068; TestInfantry.java:276-299,361-363,657-658.
    it('renders duplicate native CLLBXAC10 rows without duplicate keys, preserves allowed-motive add restriction, removes one row while retaining sibling and ammo, then clears ammo on final removal', () => {
      const store = createInfantryStore(
        loadCatalogState('clan-field-gun-point-tracked-clbx10-advanced.json'),
      );
      expect(store.getState().fieldGuns.map((g) => g.assignmentId)).toEqual([
        'inf-mount-1',
        'inf-mount-3',
      ]);
      const initialWeight = computeInfantryStateCarryingWeight(
        store.getState(),
      );
      expect(initialWeight.available).toBe(true);
      if (!initialWeight.available) return;

      renderFieldGunView(kind, store);

      expect(duplicateKeyErrors(consoleErrorSpy)).toEqual([]);
      const weightCell =
        kind === 'buildTab' ? renderTransportWeightCell(store) : null;
      expect(getFieldGunRemoveButtons()).toHaveLength(2);
      const panel = getFieldGunsPanel();
      const siblingRowNode = panel.querySelector(
        '[data-assignment-id="inf-mount-3"]',
      );
      expect(siblingRowNode).not.toBeNull();
      // Preserves existing allowed-motive constraint (Tracked is not Foot/Motorized).
      expect(
        within(panel).getByText('Field guns require Foot or Motorized motive.'),
      ).toBeInTheDocument();
      expect(getAddFieldGunSelect()).toBeDisabled();

      // Remove ONLY the first CLLBXAC10 (inf-mount-1): sibling (inf-mount-3) + cluster ammo stay.
      fireEvent.click(getFieldGunRemoveButtons()[0]);

      expect(getFieldGunRemoveButtons()).toHaveLength(1);
      expect(
        panel.querySelector('[data-assignment-id="inf-mount-1"]'),
      ).toBeNull();
      expect(panel.querySelector('[data-assignment-id="inf-mount-3"]')).toBe(
        siblingRowNode,
      );
      expect(store.getState().fieldGuns).toHaveLength(1);
      expect(store.getState().fieldGuns[0].assignmentId).toBe('inf-mount-3');
      const oneLeftFG = fieldGunEquipmentRows(store.getState());
      expect(oneLeftFG.filter((r) => r.name === 'CLLBXAC10')).toHaveLength(1);
      expect(
        oneLeftFG.filter((r) => r.name === 'IS LB 10-X Cluster Ammo'),
      ).toHaveLength(2);
      const oneLeftWeight = computeInfantryStateCarryingWeight(
        store.getState(),
      );
      expect(oneLeftWeight.available).toBe(true);
      if (!oneLeftWeight.available) return;
      expect(oneLeftWeight.weightExact).toBeCloseTo(
        initialWeight.weightExact - 10,
        9,
      );
      if (weightCell) {
        expect(
          within(weightCell).getByText(
            formatTons(oneLeftWeight.carryingTons, 1),
          ),
        ).toBeInTheDocument();
      }
      expect(calculateUnitBV(saveUnit(store.getState()))).toBe(
        store.getState().bvBreakdown!.final,
      );

      // Remove the remaining CLLBXAC10 (inf-mount-3): prunes orphaned cluster ammo, preserves trooper kit.
      fireEvent.click(getFieldGunRemoveButtons()[0]);

      expect(getFieldGunRemoveButtons()).toHaveLength(0);
      expect(store.getState().fieldGuns).toEqual([]);
      expect(fieldGunEquipmentRows(store.getState())).toEqual([]);
      expect(store.getState().bvBreakdown!.fieldGunBV).toBe(0);
      const zeroLeftWeight = computeInfantryStateCarryingWeight(
        store.getState(),
      );
      expect(zeroLeftWeight.available).toBe(true);
      if (!zeroLeftWeight.available) return;
      expect(zeroLeftWeight.weightExact).toBeCloseTo(
        initialWeight.weightExact - 22,
        9,
      );
      if (weightCell) {
        expect(
          within(weightCell).getByText(
            formatTons(zeroLeftWeight.carryingTons, 1),
          ),
        ).toBeInTheDocument();
      }
      const savedZero = saveUnit(store.getState());
      expect(savedZero.equipment).toEqual([
        expect.objectContaining({
          name: 'Clan Armor Kit (All)',
          location: 'TROOPERS',
        }),
      ]);
      expect(calculateUnitBV(savedZero)).toBe(
        store.getState().bvBreakdown!.final,
      );
    });

    it('removes native assigned ISThumper artillery and prunes orphaned ISThumperAmmo', () => {
      const store = createInfantryStore(
        loadCatalogState('mechanized-field-artillery-71st-mechanized.json'),
      );
      renderFieldGunView(kind, store);

      expect(duplicateKeyErrors(consoleErrorSpy)).toEqual([]);
      expect(
        within(getFieldGunsPanel()).getByText(/ISThumper/),
      ).toBeInTheDocument();
      expect(getAddFieldGunSelect()).toBeDisabled();

      fireEvent.click(getFieldGunRemoveButtons()[0]);

      expect(store.getState().fieldGuns).toEqual([]);
      expect(fieldGunEquipmentRows(store.getState())).toEqual([]);
      const weight = computeInfantryStateCarryingWeight(store.getState());
      expect(weight.available && weight.weightExact).toBeCloseTo(24, 9);
      expect(store.getState().bvBreakdown!.fieldGunBV).toBe(0);
    });

    it('preserves catalog authoring, untagged editor-added gun removal, and readOnly mode', () => {
      const store = createInfantryStore(createDefaultInfantryState());
      const { rerender } = renderFieldGunView(kind, store);

      const select = getAddFieldGunSelect();
      // 1 placeholder + 13 approved catalog entries
      expect(select.querySelectorAll('option')).toHaveLength(
        FIELD_GUN_CATALOG.length + 1,
      );

      fireEvent.change(select, { target: { value: 'ac2' } });
      expect(store.getState().fieldGuns).toHaveLength(1);
      expect(store.getState().fieldGuns[0]).toEqual(
        expect.objectContaining({
          equipmentId: 'ac2',
          assignmentId: undefined,
          sourceRow: null,
        }),
      );
      expect(getFieldGunRemoveButtons()).toHaveLength(1);
      expect(duplicateKeyErrors(consoleErrorSpy)).toEqual([]);

      // readOnly hides Remove and Add select
      rerender(
        <InfantryStoreContext.Provider value={store}>
          {kind === 'fieldGunsTab' ? (
            <InfantryFieldGunsTab readOnly />
          ) : (
            <InfantryBuildTab readOnly />
          )}
        </InfantryStoreContext.Provider>,
      );
      expect(getFieldGunRemoveButtons()).toHaveLength(0);
      expect(getFieldGunsPanel().querySelector('select')).toBeNull();

      // Re-enable editing and remove the untagged editor-added gun
      rerender(
        <InfantryStoreContext.Provider value={store}>
          {kind === 'fieldGunsTab' ? (
            <InfantryFieldGunsTab />
          ) : (
            <InfantryBuildTab />
          )}
        </InfantryStoreContext.Provider>,
      );
      fireEvent.click(getFieldGunRemoveButtons()[0]);
      expect(store.getState().fieldGuns).toEqual([]);
      expect(
        within(getFieldGunsPanel()).getByText('No field guns assigned.'),
      ).toBeInTheDocument();
    });
  },
);

describe('in-memory mutant discrimination for per-instance field gun identity and removal', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    localStorage.clear();
    consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    consoleErrorSpy.mockRestore();
  });

  function runMutatedView(
    kind: ViewKind,
    mutation: 'removeByEquipmentId' | 'keyByEquipmentId',
  ) {
    let remainingAfterOneClick = -1;
    let remainingFGRowsAfterOneClick = -1;
    let dupKeyWarnings: string[] = [];

    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      jest.doMock('@/stores/useInfantryStore', () => useInfantryStoreModule);
      jest.doMock('../infantryFieldGuns.helpers', () => {
        const actual = jest.requireActual<
          typeof import('../infantryFieldGuns.helpers')
        >('../infantryFieldGuns.helpers');
        if (mutation === 'keyByEquipmentId') {
          return {
            ...actual,
            getFieldGunAssignmentRowKey: (gun: { equipmentId: string }) =>
              gun.equipmentId,
          };
        }
        return {
          ...actual,
          useInfantryFieldGunControls: (
            readOnly: boolean,
            infantryMotive: Parameters<
              typeof actual.useInfantryFieldGunControls
            >[1],
          ) => {
            const controls = actual.useInfantryFieldGunControls(
              readOnly,
              infantryMotive,
            );
            const removeFieldGun = useInfantryStoreModule.useInfantryStore(
              (s) => s.removeFieldGun,
            );
            return {
              ...controls,
              handleRemoveFieldGun: (gun: { equipmentId: string }) => {
                if (!readOnly) {
                  removeFieldGun(gun.equipmentId);
                }
              },
            };
          },
        };
      });

      const store = createInfantryStore(
        loadCatalogState('clan-field-gun-point-tracked-clbx10-advanced.json'),
      );
      const Component =
        kind === 'fieldGunsTab'
          ? jest.requireActual<typeof import('../InfantryFieldGunsTab')>(
              '../InfantryFieldGunsTab',
            ).InfantryFieldGunsTab
          : jest.requireActual<typeof import('../InfantryBuildTab')>(
              '../InfantryBuildTab',
            ).InfantryBuildTab;

      consoleErrorSpy.mockClear();
      render(
        <InfantryStoreContext.Provider value={store}>
          <Component />
        </InfantryStoreContext.Provider>,
      );
      dupKeyWarnings = duplicateKeyErrors(consoleErrorSpy);

      fireEvent.click(getFieldGunRemoveButtons()[0]);
      remainingAfterOneClick = store.getState().fieldGuns.length;
      remainingFGRowsAfterOneClick = fieldGunEquipmentRows(
        store.getState(),
      ).length;
      cleanup();
    });

    return {
      remainingAfterOneClick,
      remainingFGRowsAfterOneClick,
      dupKeyWarnings,
    };
  }

  it.each(VIEWS)(
    '$label kills both equipmentId-removal and equipmentId-key mutants in memory',
    ({ kind }) => {
      // Mutant A: unique keys kept, but Remove calls removeFieldGun(gun.equipmentId) -> wipes sibling + ammo.
      const removeMutant = runMutatedView(kind, 'removeByEquipmentId');
      expect(removeMutant.dupKeyWarnings).toEqual([]);
      expect(removeMutant.remainingAfterOneClick).toBe(0);
      expect(removeMutant.remainingFGRowsAfterOneClick).toBe(0);

      // Mutant B: per-instance removal kept, but row key reverts to gun.equipmentId -> duplicate key warning.
      const keyMutant = runMutatedView(kind, 'keyByEquipmentId');
      expect(keyMutant.dupKeyWarnings.length).toBeGreaterThan(0);
      expect(keyMutant.remainingAfterOneClick).toBe(1);

      // Real fixed implementation: zero duplicate key warnings, 1 sibling + 2 ammo bins (3 FIELD_GUNS rows) retained.
      const fixedStore = createInfantryStore(
        loadCatalogState('clan-field-gun-point-tracked-clbx10-advanced.json'),
      );
      consoleErrorSpy.mockClear();
      renderFieldGunView(kind, fixedStore);
      expect(duplicateKeyErrors(consoleErrorSpy)).toEqual([]);
      fireEvent.click(getFieldGunRemoveButtons()[0]);
      expect(fixedStore.getState().fieldGuns).toHaveLength(1);
      expect(fieldGunEquipmentRows(fixedStore.getState())).toHaveLength(3);
    },
  );
});
