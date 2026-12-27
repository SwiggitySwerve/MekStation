import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import { AerospacePreviewTab } from '@/components/customizer/aerospace/AerospacePreviewTab';
import { AerospaceStatusBar } from '@/components/customizer/aerospace/AerospaceStatusBar';
import { buildAerospaceUnitObject } from '@/components/customizer/aerospace/buildAerospaceUnitObject';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { computeVehicleBVStructurePoints } from '@/utils/construction/vehicle/structure';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import { catalog, initializeEquipment } from './catalogRecordSheets.helpers';

beforeAll(initializeEquipment);
afterEach(() => jest.restoreAllMocks());
const service = getRecordSheetService();
function definition(family: 'vehicles' | 'aerospace', entry: { path: string }) {
  return UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units', family, entry.path),
        'utf8',
      ),
    ),
  );
}
function caravan() {
  const entry = catalog('aerospace').find(
    (e) => e.id === 'caravan-heavy-transport',
  );
  if (!entry) throw new Error('Missing Caravan');
  const raw = definition('aerospace', entry);
  if (!isDefinitionForFamily('aerospace', raw)) throw new Error('Wrong family');
  return mapAerospaceDefinitionToState(raw);
}
it('retains source BAR and custom-library BAR through a full save/reload', () => {
  const state = caravan();
  expect(state.barRating).toBe(6);
  const saved = serializeCustomAerospaceState(
    { ...state, barRating: 8 },
    {
      id: state.id,
      chassis: state.chassis,
      variant: state.model,
      era: Era.RENAISSANCE,
    },
  );
  expect(saved.armor?.type).toBe('BAR');
  expect(saved.armor?.barRating).toBe(8);
  expect(saved.aerospaceEditor.barRating).toBe(8);
  if (!isDefinitionForFamily('aerospace', saved))
    throw new Error('Wrong family');
  expect(mapAerospaceDefinitionToState(saved).barRating).toBe(8);
});
it('persists BAR in the editor draft', () => {
  const state = caravan();
  const store = createAerospaceStore(state);
  store.setState({ barRating: 8 });
  expect(
    JSON.parse(localStorage.getItem(`megamek-aerospace-${state.id}`) ?? '{}')
      .state.barRating,
  ).toBe(8);
});
// The aerospace parity test checks their sheets, but only pins the family total.
it('has at least 21 fixed-wing support aircraft in the catalog', () => {
  const entries = catalog('aerospace').filter(
    (e) => definition('aerospace', e).subType === 'FixedWingSupport',
  );
  expect(entries.length).toBeGreaterThanOrEqual(21);
});
it('keeps the status bar, live preview, PDF and print on the same BAR-aware owner result', async () => {
  const store = createAerospaceStore(caravan());
  const preview = jest
    .spyOn(service, 'renderPreview')
    .mockResolvedValue(undefined);
  const pdf = jest.spyOn(service, 'exportPDF').mockResolvedValue(undefined);
  const print = jest
    .spyOn(service, 'printRecordSheet')
    .mockResolvedValue(undefined);
  render(
    <AerospaceStoreContext.Provider value={store}>
      <AerospaceStatusBar />
      <AerospacePreviewTab />
    </AerospaceStoreContext.Provider>,
  );
  for (const barRating of [6, 8]) {
    act(() => store.setState({ barRating }));
    const expected = buildAerospaceUnitObject(store.getState()).battleValue;
    await waitFor(() =>
      expect(
        screen.getByText('Battle Value', { selector: 'span' })
          .nextElementSibling?.textContent,
      ).toBe(String(expected)),
    );
    await waitFor(() =>
      expect(preview.mock.calls.at(-1)?.[1].header.battleValue).toBe(expected),
    );
    fireEvent.click(screen.getByRole('button', { name: /Download PDF/i }));
    await waitFor(() =>
      expect(pdf.mock.calls.at(-1)?.[0].header.battleValue).toBe(expected),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Print$/i })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Print$/i }));
    await waitFor(() =>
      expect(print.mock.calls.at(-1)?.[0].header.battleValue).toBe(expected),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Download PDF/i }),
      ).toBeEnabled(),
    );
  }
});
it('maps all 25 large six-side support chassis as superheavy', () => {
  let checked = 0;
  for (const entry of catalog('vehicles')) {
    const raw = definition('vehicles', entry);
    if (
      raw.unitType !== 'Support Vehicle' ||
      raw.armor?.byLocation?.FRONT_LEFT === undefined
    )
      continue;
    checked++;
    expect(mapToVehicleState(raw).isSuperheavy).toBe(true);
  }
  expect(checked).toBe(25);
});
it.each([
  [GroundMotionType.WHEELED, 80],
  [GroundMotionType.TRACKED, 100],
  [GroundMotionType.HOVER, 50],
  [GroundMotionType.WIGE, 80],
  [GroundMotionType.RAIL, 300],
  [GroundMotionType.NAVAL, 300],
] as const)('uses the support size boundary for %s', (motionType, limit) => {
  expect(
    computeVehicleBVStructurePoints({
      tonnage: limit,
      motionType,
      isSupportVehicle: true,
    }),
  ).toBe(Math.ceil(limit / 10) * 4);
  expect(
    computeVehicleBVStructurePoints({
      tonnage: limit + 1,
      motionType,
      isSupportVehicle: true,
    }),
  ).toBe(Math.ceil((limit + 1) / 10) * 6);
});
it('keeps explicit locations and VTOL structure layouts authoritative', () => {
  expect(
    computeVehicleBVStructurePoints({
      tonnage: 600,
      motionType: GroundMotionType.RAIL,
      isSupportVehicle: true,
      structureLocations: ['Body', 'Front', 'Left', 'Right', 'Rear', 'Turret'],
    }),
  ).toBe(300);
  expect(
    computeVehicleBVStructurePoints({
      tonnage: 40,
      motionType: GroundMotionType.VTOL,
      isSupportVehicle: true,
      turretKind: 'dual',
    }),
  ).toBe(28);
});
