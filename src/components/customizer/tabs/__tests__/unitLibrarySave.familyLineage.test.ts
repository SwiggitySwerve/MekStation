/**
 * The original a vehicle, aerospace, Battle Armor, infantry or ProtoMech
 * library write records in
 * `sourceDefinition`, through the real load helper, family editor stores, save
 * owner and custom-unit routes. Compare reads only this field, so a family save
 * keeps the exact stock id (the saved document's own validated `family` names
 * the catalog), keeps a recorded saved revision on copies, records the revision
 * a copy came from, and never invents an original from names.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { resolveDesignLineage } from '@/pages-modules/compare/designCompareRoute';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import {
  hydrateOrCreateInfantry,
  unregisterInfantryStore,
} from '@/stores/infantryStoreRegistry';
import { getEditorSaveState } from '@/stores/unitSaveStateAdapters';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import {
  hydrateOrCreateVehicle,
  unregisterVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';

import {
  getLibrarySaveEditor,
  getLibrarySaveStore,
} from '../MultiUnitTabsUnitState';
import { serializeCustomLibraryState } from '../unitLibrarySave';
import { open, save as saveTab } from './unitLibraryIdentity.test-support';

const CASES = [
  { family: 'vehicles', id: 'manticore-heavy-tank' },
  { family: 'aerospace', id: 'shilone-sl-17' },
  { family: 'battlearmor', id: 'achileus-light-battle-armor-wobsqd4' },
  { family: 'infantry', id: 'clan-field-gun-point-motorized-ac5-basic' },
  { family: 'protomechs', id: 'centaur' },
] as const;
const LEGACY_CASES = [
  { family: 'vehicles', id: 'manticore-heavy-tank' },
  { family: 'battlearmor', id: 'achileus-light-battle-armor-wobsqd4' },
  { family: 'infantry', id: 'clan-field-gun-point-motorized-ac5-basic' },
  { family: 'protomechs', id: 'centaur' },
] as const;

async function save(tabId: string, variant: string) {
  const outcome = await saveTab(tabId, variant);
  if (outcome.kind !== 'saved') throw new Error(JSON.stringify(outcome));
  return outcome;
}

async function libraryId(variant: string): Promise<string> {
  const entry = (await customUnitApiService.list()).find(
    (item) => item.variant === variant,
  );
  if (!entry) throw new Error(`Library entry ${variant} missing`);
  return entry.id;
}

async function recorded(id: string) {
  const record = await customUnitApiService.getById(id);
  if (!record) throw new Error(`Saved design ${id} missing`);
  return record as unknown as Record<string, unknown>;
}

async function reopen(id: string): Promise<string> {
  const entry = (await customUnitApiService.list()).find(
    (item) => item.id === id,
  );
  if (!entry) throw new Error('Library entry missing');
  return (await open(mapCustomUnitIndexEntry(entry), 'custom')).id;
}

async function openStock(family: UnitFamily, id: string): Promise<string> {
  const entry = (
    await getCanonicalUnitService().getIndex({ family, strict: true })
  ).find((row) => row.id === id);
  if (!entry) throw new Error(`Missing catalog design ${family}/${id}`);
  return (await open(entry, 'canonical')).id;
}

function editorOf(tabId: string) {
  const tab = useTabManagerStore.getState().tabs.find((t) => t.id === tabId);
  const store = getLibrarySaveStore(tabId, tab?.unitType);
  if (!store) throw new Error(`no editable store for ${tabId}`);
  return store;
}

/** A design saved before family saves recorded lineage. */
async function saveLegacy(tabId: string, variant: string): Promise<string> {
  const data = serializeCustomLibraryState(editorOf(tabId).getState(), {
    id: tabId,
    chassis: 'Identity Probe',
    variant,
  }) as unknown as Record<string, unknown>;
  delete data.sourceDefinition;
  const result = await customUnitApiService.create(
    data as never,
    'Identity Probe',
    variant,
  );
  if (!result.success || !result.id) throw new Error(JSON.stringify(result));
  return result.id;
}

describe.each(CASES)('a stock-derived $family design', ({ family, id }) => {
  const stock = { source: 'canonical', id };

  it('records the exact stock id through save as, a resave from the stock tab, a resave after reopen and a copy', async () => {
    const stockTab = await openStock(family, id);
    await save(stockTab, 'FL-A');
    const saved = await libraryId('FL-A');
    const first = await recorded(saved);
    expect(first.sourceDefinition).toEqual(stock);
    expect(first.family).toBe(family);

    expect((await save(stockTab, 'FL-A')).version).toBe(2);
    expect((await recorded(saved)).sourceDefinition).toEqual(stock);

    const reopened = await reopen(saved);
    expect(editorOf(reopened).getState().sourceDefinition).toEqual(stock);
    // Lineage is metadata: a fresh reopen is clean.
    expect(
      getEditorSaveState(getLibrarySaveEditor(editorOf(reopened).getState()))
        .library.state,
    ).toBe('matched');
    expect((await save(reopened, 'FL-A')).version).toBe(3);
    const third = await recorded(saved);
    expect(third.sourceDefinition).toEqual(stock);
    expect(resolveDesignLineage(saved, third)).toEqual({
      status: 'known',
      base: { kind: 'stock', id, family },
    });

    await save(await reopen(saved), 'FL-B');
    const copy = await libraryId('FL-B');
    expect(copy).not.toBe(saved);
    expect((await recorded(copy)).sourceDefinition).toEqual(stock);
  });
});

describe.each(LEGACY_CASES)(
  'a $family design saved without lineage',
  ({ family, id }) => {
    it('never gains an invented original, and its copies record the exact saved revision they came from', async () => {
      const legacy = await saveLegacy(await openStock(family, id), 'FL-OLD');
      expect((await recorded(legacy)).sourceDefinition).toBeUndefined();

      const reopened = await reopen(legacy);
      expect(editorOf(reopened).getState().sourceDefinition).toBeUndefined();
      expect((await save(reopened, 'FL-OLD')).version).toBe(2);
      expect((await recorded(legacy)).sourceDefinition).toBeUndefined();

      await save(await reopen(legacy), 'FL-COPY');
      const copy = await libraryId('FL-COPY');
      const lineage = { source: 'custom', id: legacy, version: 2 };
      expect((await recorded(copy)).sourceDefinition).toEqual(lineage);

      // A copy of the copy keeps the recorded original and its version.
      await save(await reopen(copy), 'FL-COPY-2');
      const second = await libraryId('FL-COPY-2');
      const document = await recorded(second);
      expect(document.sourceDefinition).toEqual(lineage);
      expect(resolveDesignLineage(second, document)).toEqual({
        status: 'known',
        base: { kind: 'custom', id: legacy, version: 2 },
      });
    });
  },
);

describe('a reloaded vehicle browser draft', () => {
  it('keeps the recorded original without changing its save state', async () => {
    const tabId = await openStock('vehicles', 'manticore-heavy-tank');
    await save(tabId, 'FL-A');
    const storeId = editorOf(tabId).getState().id;
    expect(unregisterVehicleStore(storeId)).toBe(true);

    const restored = hydrateOrCreateVehicle(storeId, {
      name: 'Fallback',
      tonnage: 20,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(restored.getState().chassis).toBe('Identity Probe');
    expect(restored.getState().sourceDefinition).toEqual({
      source: 'canonical',
      id: 'manticore-heavy-tank',
    });
    expect(
      getEditorSaveState(getLibrarySaveEditor(restored.getState())).library
        .state,
    ).toBe('matched');

    await save(tabId, 'FL-B');
    expect((await recorded(await libraryId('FL-B'))).sourceDefinition).toEqual({
      source: 'canonical',
      id: 'manticore-heavy-tank',
    });
  });
});

describe('a reloaded infantry browser draft', () => {
  it('keeps the recorded original without changing its save state', async () => {
    const id = 'clan-field-gun-point-motorized-ac5-basic';
    const tabId = await openStock('infantry', id);
    await save(tabId, 'FL-A');
    const storeId = editorOf(tabId).getState().id;
    expect(unregisterInfantryStore(storeId)).toBe(true);

    const restored = hydrateOrCreateInfantry(storeId, { name: 'Fallback' });
    expect(restored.getState().chassis).toBe('Identity Probe');
    expect(restored.getState().sourceDefinition).toEqual({
      source: 'canonical',
      id,
    });
    expect(
      getEditorSaveState(getLibrarySaveEditor(restored.getState())).library
        .state,
    ).toBe('matched');

    await save(tabId, 'FL-B');
    expect((await recorded(await libraryId('FL-B'))).sourceDefinition).toEqual({
      source: 'canonical',
      id,
    });
  });
});

describe('a small-unit document', () => {
  it('writes only the editor original, never one its source definition carried', async () => {
    const id = 'clan-field-gun-point-motorized-ac5-basic';
    const state = editorOf(await openStock('infantry', id)).getState();
    const editor = getLibrarySaveEditor(state);
    if (editor.store !== 'infantry') throw new Error(editor.store);
    const librarySource = editor.state.librarySource;
    if (!librarySource) throw new Error('stock infantry has no source');
    const write = (sourceDefinition: typeof state.sourceDefinition) =>
      (
        serializeCustomLibraryState(
          {
            ...state,
            sourceDefinition,
            librarySource: {
              ...librarySource,
              sourceDefinition: { source: 'custom', id: 'stale-source' },
            },
          } as typeof state,
          { id: 'probe', chassis: 'Identity Probe', variant: 'FL-S' },
        ) as unknown as Record<string, unknown>
      ).sourceDefinition;
    expect(write(state.sourceDefinition)).toEqual({ source: 'canonical', id });
    expect(write(undefined)).toBeUndefined();
  });
});
