/**
 * The status bar, PreviewTab and RecordSheetPreview project the same BV from the one owner of
 * `projectEditableMech`'s input. Real catalog units, real calculator, real components; only canvas
 * drawing and the frame are no-ops.
 *
 * Before the owner, PreviewTab dropped `bvContext` and printed Masakari L at 2467 against 3695.
 */
import React from 'react';

import type { IUnitConfig } from '@/services/printing/recordsheet/types';

import { RecordSheetPreview } from '@/components/customizer/preview/RecordSheetPreview';
import { PreviewTab } from '@/components/customizer/tabs/PreviewTab';
import {
  buildEditableMechProjectionInput,
  type IEditableMechProjectionInput,
} from '@/services/construction/editableMechProjection';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import { RecordSheetService } from '@/services/printing/RecordSheetService';

import { editorSheetHarness, statusBV } from './editorBV.test-support';

const { capture, openUnit, renderSheet } = editorSheetHarness('');

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: true }),
}));
jest.mock('@/components/customizer/preview/PreviewTabFrame', () => ({
  PreviewTabFrame: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/customizer/preview/RecordSheetCanvasPreview', () => ({
  RecordSheetCanvasPreview: () => null,
  useRecordSheetCanvasRenderer: ({
    unitObject,
  }: {
    unitObject: IUnitConfig;
  }) => {
    capture(unitObject);
    return { current: null };
  },
  useRecordSheetToolbarActions: () => ({}),
}));

const UNITS = [
  [
    'atlas-as7-d',
    'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
    1897,
  ],
  [
    'masakari-l',
    'public/data/units/battlemechs/6-dark-age/advanced/Masakari L.json',
    3695,
  ],
  [
    'mad-cat-prime',
    'public/data/units/battlemechs/3-succession-wars/advanced/Mad Cat Prime.json',
    2737,
  ],
] as const;

beforeAll(initializeEquipment);

describe.each(UNITS)('%s', (_id, file, expectedBV) => {
  it('PreviewTab prints the status-bar BV', async () => {
    const store = openUnit(file);
    const config = await renderSheet(store, <PreviewTab />);
    expect(config.battleValue).toBe(statusBV(store));
    expect(config.battleValue).toBe(expectedBV);
    expect(new RecordSheetService().extractData(config)).toMatchObject({
      header: { battleValue: expectedBV },
    });
  });

  it('RecordSheetPreview prints the status-bar BV', async () => {
    const store = openUnit(file);
    const config = await renderSheet(store, <RecordSheetPreview />);
    expect(config.battleValue).toBe(statusBV(store));
    expect(config.battleValue).toBe(expectedBV);
  });
});

describe('buildEditableMechProjectionInput', () => {
  it('carries every projection field, bvContext included, by identity', () => {
    const state = openUnit(UNITS[1][1]).getState();
    const input = buildEditableMechProjectionInput(state);
    expect(input.bvContext).toBe(state.bvContext);
    expect(input.bvContext).toBeDefined();
    for (const key of [
      'jumpMP',
      'name',
      'chassis',
      'model',
      'tonnage',
      'configuration',
      'techBase',
      'techBaseMode',
      'componentTechBases',
      'engineType',
      'engineRating',
      'internalStructureType',
      'gyroType',
      'cockpitType',
      'armorType',
      'armorAllocation',
      'heatSinkType',
      'heatSinkCount',
      'equipment',
    ] as const)
      expect(input[key]).toBe(state[key as keyof typeof state]);
  });

  it('picks only projection fields and leaves absent ones absent', () => {
    const input = buildEditableMechProjectionInput({
      name: 'x',
      chassis: 'x',
      model: 'x',
      tonnage: 20,
      stray: 1,
    } as unknown as IEditableMechProjectionInput);
    expect(Object.keys(input).sort()).toEqual([
      'chassis',
      'model',
      'name',
      'tonnage',
    ]);
  });
});
