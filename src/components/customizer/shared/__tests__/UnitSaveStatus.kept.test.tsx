/**
 * The library label keeps its reading with the editor's state object. It must
 * be read once per change and never outlive what it was read from.
 */
import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { resetEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitFromFullState } from '@/stores/unitStoreRegistry';
import * as adapters from '@/unit-editor/unitSaveStateAdapters';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  clearSaveFamilies,
  SAVE_TEST_ID,
  saveFamilies,
} from '../../tabs/__tests__/saveStateFamilies.test-support';
import { LibraryStatusProbe } from './LibraryStatusProbe.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
jest.mock('@/unit-editor/unitSaveStateAdapters', () => {
  const actual = jest.requireActual<typeof adapters>(
    '@/unit-editor/unitSaveStateAdapters',
  );
  return {
    ...actual,
    getEditorSaveState: jest.fn(actual.getEditorSaveState),
  };
});
const readings = jest.mocked(adapters.getEditorSaveState);

async function loadCatalog(): Promise<void> {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
}

beforeEach(clearSaveFamilies);
afterEach(clearSaveFamilies);

it.each(saveFamilies)(
  'reads the $family design once per change, however many places show it',
  async ({ setup, unitType }) => {
    await loadCatalog();
    const session = setup();
    const save = (version: number) =>
      session.store.setState({
        librarySave: adapters.createEditorLibrarySaveReceipt(session.editor(), {
          id: 'kept',
          version,
        }),
        isModified: false,
      });
    save(1);
    render(
      <>
        <LibraryStatusProbe unitId={SAVE_TEST_ID} unitType={unitType} />
        <LibraryStatusProbe unitId={SAVE_TEST_ID} unitType={unitType} />
      </>,
    );
    const [first, second] = screen.getAllByRole('status');
    const saved = session.store.getState();
    const steps: [() => void, string][] = [
      [session.editNested, 'Changed Since v1'],
      [() => session.store.setState(saved), 'In Library v1'],
      [session.editNested, 'Changed Since v1'],
      [() => save(2), 'In Library v2'],
    ];
    for (const [change, label] of steps) {
      readings.mockClear();
      act(change);
      expect(first).toHaveTextContent(label);
      expect(second).toHaveTextContent(label);
      expect(readings).toHaveBeenCalledTimes(1);
    }
  },
);

it('reads an unchanged design again once the equipment catalog has loaded', async () => {
  await loadCatalog();
  const store = createUnitFromFullState(
    new UnitLoaderService().mapToUnitState(parseUnit(atlas), true),
  );
  const state = store.getState();
  store.setState({
    librarySave: adapters.createEditorLibrarySaveReceipt(
      { store: 'battlemech', state },
      { id: 'kept', version: 1 },
    ),
    isModified: false,
  });

  // A reloaded page shows the label before the catalog is there.
  resetEquipmentLoader();
  resetEquipmentRegistry();
  resetEquipmentLookupService();
  const { rerender } = render(<LibraryStatusProbe unitId={state.id} />);
  expect(screen.getByRole('status')).toHaveTextContent('Saved with an older');
  await act(loadCatalog);
  rerender(<LibraryStatusProbe unitId={state.id} />);
  expect(screen.getByRole('status')).toHaveTextContent('In Library v1');
});
