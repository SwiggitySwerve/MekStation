/** The Workshop and the customizer show the weapons on the body.
 * @spec docs/miniature-weapon-mounts.md */
import { act, renderHook, waitFor } from '@testing-library/react';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { logger } from '@/utils/logger';

import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';

import { partsFromSurfaces } from '../../miniatureAssets/decode';
import {
  loadAssetSurfaces,
  loadModel,
  loadWeapon,
} from '../../miniatureAssets/load';
import { fittedBody } from '../fittedBody';
import { BODY_POINTS } from '../points';
import { useFittedModel, useWeaponFit } from '../useFittedModel';
import {
  bodySurfaces,
  drawnWeapons,
  fitted,
  gun,
  shapeIds,
  weaponSurfaces,
  weaponTriangles,
} from './weaponFiles.test-support';

jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadAssetSurfaces: jest.fn(),
  loadModel: jest.fn(),
  loadWeapon: jest.fn(),
}));

const arm = (equipmentId: string) => [
  gun(equipmentId, equipmentId, MechLocation.RIGHT_ARM),
];
const PPC = weaponTriangles(...shapeIds(fitted(arm('ppc'))));
interface IProps {
  readonly design?: string;
  readonly guns?: readonly IMiniatureMount[];
}
const bodies = new Map(
  ['marauder-mad-3r', 'marauder-mad-3d'].map((id) => [id, fittedBody(id)!]),
);
const show = (initialProps: IProps) =>
  renderHook(
    ({ design = 'marauder-mad-3r', guns }: IProps) => {
      const body = bodies.get(design)!;
      return useFittedModel(
        body,
        useWeaponFit(body, guns, 75),
        { body: undefined, print: body.asset },
        'studio',
        guns,
        75,
      );
    },
    { initialProps },
  );

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(loadAssetSurfaces).mockResolvedValue(bodySurfaces());
  jest
    .mocked(loadModel)
    .mockImplementation(async (asset) =>
      partsFromSurfaces(asset.id, bodySurfaces()),
    );
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
});
afterEach(() => warn.mockRestore());

it('waits for the loadout, then draws the weapons on the body', async () => {
  const { result, rerender } = show({});
  await act(async () => {});
  expect(result.current).toMatchObject({
    parts: undefined,
    loading: true,
    armed: true,
  });
  expect(loadAssetSurfaces).not.toHaveBeenCalled();
  rerender({ guns: arm('ppc') });
  await waitFor(() => expect(drawnWeapons(result.current.parts)).toBe(PPC));
  expect(result.current).toMatchObject({ loading: false, failed: false });
  expect(result.current.parts![0].assetId).toBe('marauder-original');
  expect(loadModel).not.toHaveBeenCalled();
});

it('keeps the model on show until a swapped weapon is there', async () => {
  const { result, rerender } = show({ guns: arm('ppc') });
  await waitFor(() => expect(drawnWeapons(result.current.parts)).toBe(PPC));
  const before = result.current.parts;
  rerender({ guns: arm('large-laser') });
  expect(result.current.parts).toBe(before);
  expect(result.current.drawnFit).toBeUndefined();
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.drawnFit?.weapons[0].mount.equipmentId).toBe(
    'large-laser',
  );
  expect(drawnWeapons(result.current.parts)).not.toBe(PPC);
  expect(drawnWeapons(result.current.parts)).toBeGreaterThan(0);
});

it('reports current identities and omissions when the drawn geometry is reused', async () => {
  const { result, rerender } = show({ guns: arm('ppc') });
  await waitFor(() => expect(drawnWeapons(result.current.parts)).toBe(PPC));
  const before = result.current.parts;
  const replacement = { ...arm('ppc')[0], instanceId: 'copy' };
  const unplaced = { ...replacement, instanceId: 'spare', location: undefined };
  rerender({ guns: [replacement, unplaced] });
  expect(result.current.parts).toBe(before);
  expect(result.current.drawnFit?.weapons[0].mount).toBe(replacement);
  expect(result.current.drawnFit?.leftOff).toEqual([unplaced]);
  expect(loadWeapon).toHaveBeenCalledTimes(1);
  rerender({ guns: [replacement] });
  expect(result.current.drawnFit?.leftOff).toEqual([]);
  act(() => result.current.retry());
  expect(result.current.parts).toBe(before);
  expect(result.current.drawnFit).toBeUndefined();
  await waitFor(() =>
    expect(result.current.drawnFit?.weapons[0].mount).toBe(replacement),
  );
});

it('shows the last weapon asked for, though an earlier one arrives later', async () => {
  const arrive = new Map<string, () => void>();
  jest.mocked(loadWeapon).mockImplementation(
    ({ id, style }) =>
      new Promise((resolve) => {
        arrive.set(style, () => resolve(weaponSurfaces(id)));
      }),
  );
  const { result, rerender } = show({ guns: arm('ppc') });
  rerender({ guns: arm('large-laser') });
  await waitFor(() => expect([...arrive]).toHaveLength(2));
  await act(async () => arrive.get('laser.s3')!());
  const laser = weaponTriangles(...shapeIds(fitted(arm('large-laser'))));
  expect(laser).not.toBe(PPC);
  expect(drawnWeapons(result.current.parts)).toBe(laser);
  await act(async () => arrive.get('ppc.s2')!());
  expect(drawnWeapons(result.current.parts)).toBe(laser);
});

it('neither loads nor draws again when an edit changes no weapon', async () => {
  const { result, rerender } = show({ guns: arm('ppc') });
  await waitFor(() => expect(result.current.parts).toBeDefined());
  const before = result.current.parts;
  rerender({ guns: arm('ppc') });
  await act(async () => {});
  expect(result.current.parts).toBe(before);
  expect(loadWeapon).toHaveBeenCalledTimes(1);
});

it('never shows the weapons of one design under the name of another', async () => {
  const { result, rerender } = show({ guns: arm('ppc') });
  await waitFor(() => expect(result.current.parts).toBeDefined());
  rerender({ design: 'marauder-mad-3d' });
  expect(result.current.parts).toBeUndefined();
  expect(result.current.loading).toBe(true);
});

it('shows the bare body, with a warning, when a weapon cannot be loaded', async () => {
  jest.mocked(loadWeapon).mockRejectedValue(Error('gone'));
  const { result, rerender } = show({ guns: arm('ppc') });
  await waitFor(() => expect(result.current.parts).toBeDefined());
  expect(result.current).toMatchObject({ armed: false, failed: false });
  expect(result.current.drawnFit).toBeUndefined();
  expect(drawnWeapons(result.current.parts)).toBe(0);
  expect(warn).toHaveBeenCalled();
  // The bare body stays while the next weapon is on its way.
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
  rerender({ guns: arm('large-laser') });
  expect(result.current.parts).toBeDefined();
  await waitFor(() =>
    expect(drawnWeapons(result.current.parts)).toBeGreaterThan(0),
  );
  expect(result.current.armed).toBe(true);
  expect(result.current.drawnFit?.weapons[0].mount.equipmentId).toBe(
    'large-laser',
  );
});

it('keeps the loaded print and reports pending weapon retries until they settle', async () => {
  jest.mocked(loadWeapon).mockRejectedValueOnce(Error('offline'));
  const { result } = show({ guns: arm('ppc') });
  await waitFor(() => expect(result.current.parts).toBeDefined());
  const print = result.current.parts;
  expect(result.current.armed).toBe(false);
  expect(result.current.loading).toBe(false);
  for (const recover of [false, true]) {
    let finish!: () => void;
    jest.mocked(loadWeapon).mockImplementationOnce(
      ({ id }) =>
        new Promise((resolve, reject) => {
          finish = () =>
            recover ? resolve(weaponSurfaces(id)) : reject(Error('offline'));
        }),
    );
    act(() => result.current.retry());
    expect(result.current.parts).toBe(print);
    expect(result.current.loading).toBe(true);
    expect(result.current.armed).toBe(false);
    expect(loadModel).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(result.current.loading).toBe(false);
    expect(result.current.armed).toBe(recover);
  }
  expect(drawnWeapons(result.current.parts)).toBe(PPC);
});

it('keeps only the current print during a deferred connection point retry', async () => {
  const archer = fittedBody('archer-arc-2r')!;
  const load = BODY_POINTS[archer.asset.id];
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const points = jest
    .spyOn(BODY_POINTS, archer.asset.id)
    .mockRejectedValueOnce(Error('missing points'))
    .mockImplementationOnce(async () => {
      await pending;
      return load();
    });
  const guns = arm('medium-laser');
  try {
    const { result, rerender } = renderHook(
      (body: typeof archer) =>
        useFittedModel(
          body,
          useWeaponFit(body, guns, 70),
          { body: undefined, print: body.asset },
          'studio',
          guns,
          70,
        ),
      { initialProps: archer },
    );
    await waitFor(() => expect(result.current.parts).toBeDefined());
    const print = result.current.parts;
    expect(result.current.armed).toBe(false);
    expect(result.current.loading).toBe(false);
    act(() => result.current.retry());
    await waitFor(() => expect(points).toHaveBeenCalledTimes(2));
    expect(result.current.parts).toBe(print);
    expect(result.current.armed).toBe(false);
    expect(result.current.loading).toBe(true);
    expect(result.current.drawnFit).toBeUndefined();
    expect(loadWeapon).not.toHaveBeenCalled();
    await act(async () => resume());
    await waitFor(() => expect(result.current.armed).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.drawnFit).toBeDefined();
    expect(loadModel).toHaveBeenCalledTimes(1);
    const next = fittedBody('marauder-mad-3r')!;
    rerender(next);
    expect(result.current.parts).toBeUndefined();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.parts?.[0].assetId).toBe(next.asset.id);
  } finally {
    resume();
    points.mockRestore();
  }
});

it('reports a body which cannot be loaded, and loads all again on retry', async () => {
  jest.mocked(loadAssetSurfaces).mockRejectedValueOnce(Error('gone'));
  jest.mocked(loadModel).mockRejectedValueOnce(Error('gone'));
  const { result } = show({ guns: arm('ppc') });
  await waitFor(() => expect(result.current.failed).toBe(true));
  act(() => result.current.retry());
  await waitFor(() => expect(drawnWeapons(result.current.parts)).toBe(PPC));
  expect(result.current).toMatchObject({ armed: true, failed: false });
});
