/** A Battle Value read the server refused may be asked for again. */
import { renderHook, waitFor } from '@testing-library/react';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import { useMechCatalog } from '../useMechCatalog';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => [] }),
}));

it('asks again for Battle Values after a failed answer', async () => {
  const fetchMock = jest.fn(async (url: string) => ({
    ok: !url.includes('bvOnly'),
    status: 500,
    json: async () => ({ success: false }),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  const valueReads = () =>
    fetchMock.mock.calls.filter(([url]) => url.includes('bvOnly')).length;
  const { rerender } = renderHook(
    ({ refs }) => useMechCatalog('battlemechs' as UnitFamily, refs),
    { initialProps: { refs: [] as string[] } },
  );
  await waitFor(() => expect(valueReads()).toBe(1));
  await new Promise((resolve) => setTimeout(resolve, 0));

  // Another family at a seat runs the reads again.
  rerender({ refs: ['vehicles:some-tank'] });

  await waitFor(() =>
    expect(
      fetchMock.mock.calls.filter(([url]) => url === '/api/catalog?bvOnly=true')
        .length,
    ).toBe(2),
  );
});
