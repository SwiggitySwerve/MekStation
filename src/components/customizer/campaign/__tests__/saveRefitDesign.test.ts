/** The order's design is the whole unit in the editor, saved as a new one. */
import { buildCampaignEditorUnitState } from '@/lib/campaign/customizer/campaignCustomizerSession';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  createUnitFromFullState,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { generateUUID } from '@/utils/uuid';

import { saveRefitDesign } from '../saveRefitDesign';

let editorId: string;

beforeEach(() => {
  editorId = generateUUID();
  createUnitFromFullState(
    buildCampaignEditorUnitState({
      editorUnitId: editorId,
      unit: {
        unitId: 'unit-1',
        unitName: 'Centurion',
        chassisVariant: 'CN9-A',
        readiness: 'Ready',
      },
      currentConfiguration: STANDARD_50_TON_CONFIGURATION,
      rulesLevel: RulesLevel.STANDARD,
    }),
  );
  useTabManagerStore
    .getState()
    .addTab({ id: editorId, name: 'Centurion', tonnage: 50 });
  jest.spyOn(customUnitApiService, 'suggestCloneName').mockResolvedValue({
    chassis: 'Centurion',
    variant: 'CN9-A',
    suggestedVariant: 'CN9-A-Custom-1',
  });
});

afterEach(() => jest.restoreAllMocks());

it('saves a new library design and returns its exact version', async () => {
  const create = jest
    .spyOn(customUnitApiService, 'create')
    .mockResolvedValue({ success: true, id: 'custom-9', version: 1 });
  const save = jest.spyOn(customUnitApiService, 'save');
  expect(await saveRefitDesign(editorId)).toEqual({
    unitRef: 'custom-9',
    sourceVersion: 1,
    chassis: 'Centurion',
    variant: 'CN9-A-Custom-1',
  });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      tonnage: 50,
      armor: expect.objectContaining({ allocation: expect.anything() }),
      equipment: expect.any(Array),
    }),
    'Centurion',
    'CN9-A-Custom-1',
  );
  expect(save).not.toHaveBeenCalled();
});

it('reports why the library refused the design', async () => {
  jest
    .spyOn(customUnitApiService, 'create')
    .mockResolvedValue({ success: false, error: 'Disk full' });
  await expect(saveRefitDesign(editorId)).rejects.toThrow('Disk full');
  expect(getUnitStore(editorId)?.getState().librarySave).toBeUndefined();
});

it('takes the next free name when another save took the suggested one', async () => {
  jest
    .spyOn(customUnitApiService, 'suggestCloneName')
    .mockResolvedValueOnce({
      chassis: 'Centurion',
      variant: 'CN9-A',
      suggestedVariant: 'CN9-A-Custom-1',
    })
    .mockResolvedValueOnce({
      chassis: 'Centurion',
      variant: 'CN9-A',
      suggestedVariant: 'CN9-A-Custom-2',
    });
  jest
    .spyOn(customUnitApiService, 'create')
    .mockResolvedValueOnce({
      success: false,
      error: 'Unit "Centurion CN9-A-Custom-1" already exists',
      requiresRename: true,
    })
    .mockResolvedValueOnce({ success: true, id: 'custom-10', version: 1 });
  expect(await saveRefitDesign(editorId)).toMatchObject({
    unitRef: 'custom-10',
    variant: 'CN9-A-Custom-2',
  });
});
