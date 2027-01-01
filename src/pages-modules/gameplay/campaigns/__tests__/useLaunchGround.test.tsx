/** The launch page waits for the star map, but not for ever. */
import { act, renderHook } from '@testing-library/react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { isStarMapLoaded, loadStarMap } from '@/lib/starmap/starMap';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import { useLaunchGround } from '../useLaunchGround';
import { GIVE_UP_MS } from '../useMissionMap';

jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: jest.fn(actual.isStarMapLoaded),
    loadStarMap: jest.fn(actual.loadStarMap),
  };
});

let battle: IContractBattle;
beforeAll(async () => {
  battle = {
    id: 'scn-1',
    forceId: 'lance-1',
    role: CombatRole.PATROL,
    enemy: 'Kurita',
    scenarioType: 'probe',
    conditions: {},
    strengthPercent: 100,
    offeredOn: '3025-01-03',
    dueOn: '3025-01-10',
    site: await galateaSite(),
  };
});
beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(isStarMapLoaded).mockReturnValue(false);
  jest.mocked(loadStarMap).mockReturnValue(new Promise(() => undefined));
});
afterEach(() => jest.useRealTimers());

it('stops waiting for a star map that never comes, and can wait again', async () => {
  const chosen = { climate: 'scorched' } as const;
  const { result } = renderHook(() =>
    useLaunchGround(battle, 'Galatea', chosen, true),
  );
  await act(() => jest.advanceTimersByTimeAsync(GIVE_UP_MS - 1));
  expect(result.current).toMatchObject({ pending: true, refused: undefined });
  await act(() => jest.advanceTimersByTimeAsync(1));
  expect(result.current).toMatchObject({
    pending: false,
    refused: 'The star map could not be loaded.',
    // The launch fights the offer, as the page says.
    ground: null,
    battle,
  });
  act(() => result.current.retry!());
  expect(result.current).toMatchObject({ pending: true, refused: undefined });
  await act(() => jest.advanceTimersByTimeAsync(GIVE_UP_MS));
  expect(result.current.pending).toBe(false);
});
