import { renderHook, waitFor } from '@testing-library/react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { storedMissionMap } from '@/lib/campaign/encounter/reusableEncounter';
import { createCampaign } from '@/types/campaign/Campaign';

import { useStoredMissionMap } from '../useStoredMissionMap';

jest.mock('@/lib/campaign/encounter/reusableEncounter', () => ({
  storedMissionMap: jest.fn(async () => undefined),
}));

const campaign = createCampaign('Gray Lancers', 'Davion');
const sentWith = (pilotId: string) => ({
  campaign,
  missionKey: 'mission-1',
  battle: { id: 'battle-1', encounterId: 'enc-1' } as IContractBattle,
  rosterUnits: [
    {
      unitId: 'u-1',
      unitRef: 'atlas-as7-d',
      unitName: 'Atlas',
      chassisVariant: 'AS7-D',
      readiness: 'Ready',
      pilotId,
    } satisfies IRosterUnitProjection,
  ],
});

it('asks again for another pilot, as the launch then makes a new battle', async () => {
  const { result, rerender } = renderHook(
    ({ pilot }) => useStoredMissionMap(sentWith(pilot), false),
    { initialProps: { pilot: 'p-1' } },
  );
  await waitFor(() => expect(result.current.reading).toBe(false));
  rerender({ pilot: 'p-1' });
  expect(storedMissionMap).toHaveBeenCalledTimes(1);

  rerender({ pilot: 'p-2' });
  expect(result.current.reading).toBe(true);
  await waitFor(() => expect(result.current.reading).toBe(false));
  expect(storedMissionMap).toHaveBeenCalledTimes(2);
  expect(jest.mocked(storedMissionMap).mock.lastCall![0].units).toEqual([
    expect.objectContaining({ pilotRef: 'p-2' }),
  ]);
});
