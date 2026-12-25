/** What the launch page says about each unit before anybody launches. */
import { renderHook, waitFor } from '@testing-library/react';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IReinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { useMissionArrivals } from '@/lib/campaign/readiness/useMissionArrivals';

const unit = (unitId: string, unitRef: string) =>
  ({ unitId, unitName: unitId, unitRef }) as IRosterUnitProjection;
const UNITS = [
  unit('own', 'atlas-as7-d'),
  unit('slow', 'atlas-as7-d'),
  unit('fast', 'locust-lct-1v'),
];
const TERMS: IReinforcementTerms = {
  present: new Set(['own']),
  sooner: 0,
  groupOf: () => 'recon',
  delayOf: () => 1,
};

const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async (url: string) => {
    const text = await readFile(
      join(process.cwd(), 'public', decodeURIComponent(url)),
      'utf8',
    );
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

it('gives a unit’s turn beside the units chosen, chosen or not', async () => {
  const { result, rerender } = renderHook(
    ({ selected }) => useMissionArrivals(TERMS, UNITS, selected),
    { initialProps: { selected: ['own', 'fast'] } },
  );
  expect(result.current?.('own')).toBe('start');
  expect(result.current?.('fast')).toBe('later');
  await waitFor(() =>
    expect(result.current?.('fast')).toEqual({ turn: 3, delayed: false }),
  );
  // The Atlas would hold its force up.
  expect(result.current?.('slow')).toEqual({ turn: 8, delayed: false });
  rerender({ selected: ['own', 'fast', 'slow'] });
  expect(result.current?.('fast')).toEqual({ turn: 8, delayed: false });
  // With nobody of the battle's force, the first to arrive start on the map.
  rerender({ selected: ['fast'] });
  expect(result.current?.('fast')).toBe('start');
});

it('says nothing when everybody starts on the map', () => {
  const { result } = renderHook(() =>
    useMissionArrivals(undefined, UNITS, ['own']),
  );
  expect(result.current).toBeUndefined();
});
