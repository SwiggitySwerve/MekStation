/**
 * Each body loads its own points, so a file which cannot be loaded costs the
 * weapons of that body and of no other.
 * @spec docs/miniature-weapon-mounts.md
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import { logger } from '@/utils/logger';

import { loadFitter, retryFitter, useFitter } from '../fitter';
import { BODY_POINTS } from '../points';
import { MAD_3R } from './weaponFiles.test-support';

const MARAUDER = 'marauder-original';
const ARCHER = 'archer-original';
const ATLAS = 'atlas-original';
jest.mock('../points', () => {
  const real = jest.requireActual<typeof import('../points')>('../points');
  return {
    BODY_POINTS: Object.fromEntries(
      Object.entries(real.BODY_POINTS).map(([id, load]) => [id, jest.fn(load)]),
    ),
  };
});
const asked = (id: string) => jest.mocked(BODY_POINTS[id]);

it('keeps the other bodies armed when the points of one do not load', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  asked(ARCHER).mockRejectedValueOnce(Error('offline'));
  const { result, rerender } = renderHook(({ id }) => useFitter(id), {
    initialProps: { id: ARCHER as string | undefined },
  });
  await waitFor(() => expect(result.current).toBeNull());
  expect(warn).toHaveBeenCalledTimes(1);

  // The next body starts as not loaded, never with what the last one had.
  rerender({ id: MARAUDER });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBeInstanceOf(Function));
  expect(result.current!(MAD_3R, 75).leftOff).toEqual([]);

  rerender({ id: undefined });
  expect(result.current).toBeUndefined();

  // Back on the first one it asks again.
  rerender({ id: ARCHER });
  await waitFor(() => expect(result.current).toBeInstanceOf(Function));
  expect(asked(ARCHER)).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});

it('loads the points of a body once for all who draw it', async () => {
  const [one, two] = await Promise.all([loadFitter(ATLAS), loadFitter(ATLAS)]);
  expect(one).toBe(two);
  act(() => retryFitter(ATLAS));
  expect(await loadFitter(ATLAS)).toBe(one);
  expect(asked(ATLAS)).toHaveBeenCalledTimes(1);
});
