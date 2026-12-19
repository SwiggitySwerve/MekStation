/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { act, renderHook } from '@testing-library/react';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMiniatureMount } from '../loadout/types';

import {
  loadStockMounts,
  useStockMounts,
  type StockLoadState,
} from '../stockLoadout';

const getById = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getById }),
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mount = (id: string): IMiniatureMount => ({
  instanceId: 'mount:Left Arm:' + id + ':0',
  equipmentId: id,
  name: id,
  location: MechLocation.LEFT_ARM,
});

describe('loadStockMounts', () => {
  beforeEach(() => {
    getById.mockReset();
  });

  it('rejects a missing or different record', async () => {
    getById.mockResolvedValueOnce(null);
    await expect(loadStockMounts('atlas-as7-k')).rejects.toThrow(
      'No stock record for atlas-as7-k',
    );
    getById.mockResolvedValueOnce({ id: 'atlas-as7-d', equipment: [] });
    await expect(loadStockMounts('atlas-as7-k')).rejects.toThrow(
      'No stock record for atlas-as7-k',
    );
    expect(getById).toHaveBeenCalledWith('atlas-as7-k', {
      family: 'battlemechs',
      strict: true,
    });
  });
});

describe('useStockMounts', () => {
  it('never reports a late result for a previously selected design', async () => {
    const loads = new Map<
      string,
      ReturnType<typeof deferred<readonly IMiniatureMount[]>>
    >();
    const load = jest.fn((id: string) => {
      const next = deferred<readonly IMiniatureMount[]>();
      loads.set(id, next);
      return next.promise;
    });
    const { result, rerender } = renderHook(
      ({ id }) => useStockMounts(id, load),
      { initialProps: { id: 'a' } },
    );
    expect(result.current.state).toEqual({ status: 'loading', unitId: 'a' });
    rerender({ id: 'b' });
    expect(result.current.state).toEqual({ status: 'loading', unitId: 'b' });
    await act(async () => loads.get('a')!.resolve([mount('ppc')]));
    expect(result.current.state).toEqual({ status: 'loading', unitId: 'b' });
    await act(async () => loads.get('b')!.resolve([mount('ac-5')]));
    expect(result.current.state).toEqual({
      status: 'ready',
      unitId: 'b',
      mounts: [mount('ac-5')],
    });
  });

  it('hides a ready result as soon as the selection changes', async () => {
    const load = jest.fn(async (id: string) => [mount(id)]);
    const rendered: { id: string; state: StockLoadState }[] = [];
    const { result, rerender } = renderHook(
      ({ id }) => {
        const value = useStockMounts(id, load);
        rendered.push({ id, state: value.state });
        return value;
      },
      { initialProps: { id: 'a' } },
    );
    await act(async () => undefined);
    expect(result.current.state.status).toBe('ready');
    load.mockImplementation(() => new Promise(() => undefined));
    rendered.length = 0;
    rerender({ id: 'b' });
    expect(rendered.length).toBeGreaterThan(0);
    for (const frame of rendered)
      expect(frame.state).toEqual({ status: 'loading', unitId: frame.id });
  });

  it('reports a failure and retries the same design', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([mount('ppc')]);
    const { result } = renderHook(() => useStockMounts('a', load));
    await act(async () => undefined);
    expect(result.current.state).toEqual({
      status: 'error',
      unitId: 'a',
      message: 'offline',
    });
    await act(async () => result.current.retry());
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith('a');
    expect(result.current.state).toMatchObject({
      status: 'ready',
      unitId: 'a',
    });
  });
});
