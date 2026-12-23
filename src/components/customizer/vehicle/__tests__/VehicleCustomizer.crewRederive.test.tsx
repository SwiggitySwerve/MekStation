import { render, waitFor } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { VehicleCustomizer } from '@/components/customizer/vehicle/VehicleCustomizer';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  clearAllVehicleStores,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';

import legacyVehicleDrafts from '../../../../stores/__tests__/fixtures/vehicle-legacy-drafts-00cbe6479.json';

// The tab registry's preview chain imports jspdf, an ESM-only module.
jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

afterEach(() => clearAllVehicleStores(true));

// 4a-1 review round 2 (N2): the customizer re-derives crew once the catalog is
// ready. A draft restored before the catalog loads reads unknown crew; mounting
// the customizer starts the registry load (useEquipmentRegistry), and the effect
// then writes the derived crew without marking the draft edited.

it('derives a restored draft’s unknown crew once the catalog is ready, and stays clean', async () => {
  expect(getEquipmentRegistry().isReady()).toBe(false);
  const sample = legacyVehicleDrafts.cases.find(
    (entry) => entry.label === 'C2-aithon',
  )!;
  const envelope = JSON.parse(sample.rawDraft) as { state: VehicleState };
  localStorage.setItem(
    sample.storageKey,
    JSON.stringify({ ...envelope, state: { ...envelope.state, crewSize: 12 } }),
  );
  const store = hydrateOrCreateVehicle(envelope.state.id, {
    name: 'fallback',
    tonnage: envelope.state.tonnage,
    techBase: envelope.state.techBase,
  });
  expect(store.getState().crewSize).toBeNull();
  const saveState = () =>
    getEditorSaveState({ store: 'vehicle', state: store.getState() });
  // This receipt predates portable source IDs and the controls field.
  // Loading the catalog must leave its classification and bytes alone.
  const before = saveState();
  expect(before).toMatchObject({
    modification: 'clean',
    library: { state: 'saved-older-writer' },
  });

  render(<VehicleCustomizer store={store} />);

  await waitFor(() => expect(getEquipmentRegistry().isReady()).toBe(true));
  await waitFor(() => expect(store.getState().crewSize).toBe(7));
  expect(store.getState().isModified).toBe(false);
  expect(saveState()).toEqual(before);
  expect(store.getState().librarySave).toEqual(envelope.state.librarySave);
});
