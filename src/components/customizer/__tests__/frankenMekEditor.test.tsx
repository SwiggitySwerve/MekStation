/** The whole editor opens a published FrankenMek with jump jets. */
import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import React from 'react';

import { UnitEditorWithRouting } from '@/components/customizer/UnitEditorWithRouting';
import { ToastProvider } from '@/components/shared/Toast';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';

beforeAll(initializeEquipment);

it.each([
  'Temax Cat Ninjabolt TMC-NB',
  'Schwerer Gustav Unknown', // no jump jets
])('opens the %s', async (name) => {
  const store = createUnitStore(
    unitLoaderService.mapToUnitState(
      parseUnit(
        JSON.parse(
          readFileSync(
            `public/data/units/battlemechs/5-civil-war/standard/${name}.json`,
            'utf8',
          ),
        ),
      ),
      true,
    ),
  );
  await act(async () => {
    render(
      <ToastProvider>
        <UnitStoreContext.Provider value={store}>
          <UnitEditorWithRouting
            activeTabId="overview"
            onTabChange={() => {}}
          />
        </UnitStoreContext.Provider>
      </ToastProvider>,
    );
  });
  expect(screen.getAllByText('Build Summary').length).toBeGreaterThan(0);
});
