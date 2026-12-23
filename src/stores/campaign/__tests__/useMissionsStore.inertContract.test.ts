import type { IContract } from '@/types/campaign/Mission';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

import { createMissionsStore } from '../useMissionsStore';

/** The active contracts a store lists after adding one of this rules version. */
function activeContracts(lifecycleRulesVersion: unknown): readonly IContract[] {
  const store = createMissionsStore('c-inert');
  store.getState().addMission({
    ...createContract({
      id: 'contract-1',
      name: 'Inert Test',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
    }),
    lifecycleRulesVersion,
  } as IContract);
  return store.getState().getActiveContracts();
}

it.each([3, 9, 'two', 0])(
  'does not list a contract this build cannot process as active: rules version %s',
  (version) => expect(activeContracts(version)).toEqual([]),
);

it.each([1, 2])(
  'lists a contract with rules version %s as active',
  (version) => {
    expect(activeContracts(version)).toHaveLength(1);
  },
);
