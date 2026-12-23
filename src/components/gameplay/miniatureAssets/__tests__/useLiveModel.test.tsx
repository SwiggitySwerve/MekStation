/** The Workshop and the customizer draw guns on one loaded body. */
import { act, renderHook, waitFor } from '@testing-library/react';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { logger } from '@/utils/logger';

import type { IMountBodyFiles } from '../pack';

import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { loadLiveBody } from '../liveBody';
import { useLiveModel } from '../useLiveModel';
import { MountLevel, sculpt, surfaces } from '../weaponGeometry';

jest.mock('../liveBody', () => ({ loadLiveBody: jest.fn() }));

const table = PREPARED_HARDPOINTS.table('panther-alley-cat-1')!;
const live = {
  table,
  surfaces: surfaces(
    sculpt(MountLevel.Studio, (f) => {
      f.block('t', MechPartMaterial.Armor, [0, 0, 35], [8, 8, 12], 0.4, 0.1);
    }),
    MechPartGroup.Upper,
  ),
};
const body = { id: 'panther-bare' } as IMountBodyFiles;
const ppc = [
  {
    instanceId: 'ra',
    equipmentId: 'ppc',
    name: 'PPC',
    location: MechLocation.RIGHT_ARM,
  },
];
const size = (parts: ReturnType<typeof useLiveModel>['parts']) =>
  parts?.reduce((n, p) => n + p.skin!.indices.length, 0) ?? 0;

it('waits for the loadout and redraws without another load', async () => {
  jest.mocked(loadLiveBody).mockResolvedValue(live);
  const { result, rerender } = renderHook(
    ({ guns }: { guns?: typeof ppc }) => useLiveModel(body, 'studio', guns, 35),
    { initialProps: {} as { guns?: typeof ppc } },
  );
  await waitFor(() => expect(loadLiveBody).toHaveBeenCalledTimes(1));
  await act(async () => {});
  expect(result.current).toMatchObject({ loading: true, failed: false });
  rerender({ guns: [] });
  const bare = size(result.current.parts);
  expect(bare).toBeGreaterThan(0);
  rerender({ guns: ppc });
  expect(size(result.current.parts)).toBeGreaterThan(bare);
  expect(loadLiveBody).toHaveBeenCalledTimes(1);
});

it('reports a failed body and loads it again on retry', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(loadLiveBody).mockRejectedValueOnce(Error('gone'));
  const { result } = renderHook(() => useLiveModel(body, 'studio', ppc, 35));
  await waitFor(() => expect(result.current.failed).toBe(true));
  jest.mocked(loadLiveBody).mockResolvedValue(live);
  act(() => result.current.retry());
  await waitFor(() => expect(size(result.current.parts)).toBeGreaterThan(0));
  warn.mockRestore();
});
