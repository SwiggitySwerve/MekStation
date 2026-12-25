/** What the launch page says about each unit before anybody launches. */
import { renderHook, waitFor } from '@testing-library/react';

import type { IReinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { useMissionArrivals } from '@/lib/campaign/readiness/useMissionArrivals';
import { publicCatalogFetch } from '@/lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';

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
  globalThis.fetch = publicCatalogFetch();
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

/** The first read of the designs also loads the code for them. */
const READ = { timeout: 20_000 };
jest.setTimeout(30_000);

it('gives a unit’s turn beside the units chosen, chosen or not', async () => {
  const { result, rerender } = renderHook(
    ({ selected }) => useMissionArrivals(TERMS, UNITS, selected),
    { initialProps: { selected: ['own', 'fast'] } },
  );
  expect(result.current?.('own')).toBe('start');
  expect(result.current?.('fast')).toBe('later');
  await waitFor(
    () => expect(result.current?.('fast')).toEqual({ turn: 3, delayed: false }),
    READ,
  );
  // The Atlas would hold its force up.
  expect(result.current?.('slow')).toEqual({ turn: 8, delayed: false });
  rerender({ selected: ['own', 'fast', 'slow'] });
  expect(result.current?.('fast')).toEqual({ turn: 8, delayed: false });
  // With nobody of the battle's force, the first to arrive start on the map.
  rerender({ selected: ['fast'] });
  expect(result.current?.('fast')).toBe('start');
});

it('says when a unit comes after the battle’s last turn', async () => {
  const shown = (lastTurn: number) =>
    renderHook(() =>
      useMissionArrivals(TERMS, UNITS, ['own', 'slow'], lastTurn),
    ).result;
  const [ended, inTime] = [shown(7), shown(8)];
  await waitFor(
    () =>
      expect(ended.current?.('slow')).toEqual({
        turn: 8,
        delayed: false,
        battleEnds: 7,
      }),
    READ,
  );
  await waitFor(
    () => expect(inTime.current?.('slow')).toEqual({ turn: 8, delayed: false }),
    READ,
  );
});

it('says nothing when everybody starts on the map', () => {
  const { result } = renderHook(() =>
    useMissionArrivals(undefined, UNITS, ['own']),
  );
  expect(result.current).toBeUndefined();
});
