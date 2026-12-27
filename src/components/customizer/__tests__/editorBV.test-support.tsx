/**
 * Opens catalog units in the unit store and reads the Battle Value the editor
 * shows for them.
 */
import { act, render, renderHook } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import type { IUnitConfig } from '@/services/printing/recordsheet/types';

import { useUnitEditorRoutingStats } from '@/components/customizer/UnitEditorWithRoutingStats';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitStoreContext, createUnitStore } from '@/stores/unit/useUnitStore';

type UnitStore = ReturnType<typeof createUnitStore>;

/** The status bar's Battle Value for the unit as it stands in the store. */
export function statusBV(store: UnitStore) {
  const state = store.getState();
  const { result } = renderHook(() =>
    useUnitEditorRoutingStats({
      ...state,
      unitName: state.name,
      validation: { status: 'valid', errorCount: 0, warningCount: 0 },
    }),
  );
  return result.current.unitStats.battleValue;
}

/**
 * One suite's harness over the catalog files under `directory`. The suite's
 * canvas renderer mock hands `capture` the sheet that `renderSheet` returns.
 */
export function editorSheetHarness(directory: string) {
  let sheetConfig: IUnitConfig | undefined;

  return {
    capture(config: IUnitConfig): void {
      sheetConfig = config;
    },

    openUnit(file: string): UnitStore {
      const raw: unknown = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), directory, file), 'utf8'),
      );
      return createUnitStore(
        unitLoaderService.mapToUnitState(
          parseUnit(raw as Parameters<typeof parseUnit>[0]),
          true,
        ),
      );
    },

    async renderSheet(
      store: UnitStore,
      element: React.ReactElement,
    ): Promise<IUnitConfig> {
      sheetConfig = undefined;
      await act(async () => {
        render(
          <UnitStoreContext.Provider value={store}>
            {element}
          </UnitStoreContext.Provider>,
        );
      });
      if (!sheetConfig) throw new Error('the sheet was not projected');
      return sheetConfig;
    },
  };
}
