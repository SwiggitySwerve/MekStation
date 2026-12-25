/** What the pre-battle page offers a unit to start in, from the real designs. */
import { renderHook, waitFor } from '@testing-library/react';

import type { IForce } from '@/types/force';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';

import { useStartRides } from '../useStartRides';

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const real = jest.requireActual<
    typeof import('@/engine/adapters/CompendiumAdapter')
  >('@/engine/adapters/CompendiumAdapter');
  return {
    ...real,
    adaptUnit: async (
      reference: string,
      options: Parameters<typeof real.adaptUnitFromData>[1],
    ) => real.adaptUnitFromData(catalogUnitById(reference), options),
  };
});

const force = {
  id: 'force',
  name: 'Force',
  assignments: [
    'infantry:clan-foot-point-rifle',
    'vehicles:heavy-tracked-apc',
    null,
    'atlas-as7-d',
  ].map((unitId, index) => ({
    id: `slot-${index}`,
    // The pilots of a force may come later than its units.
    pilotId: unitId && `pilot-${index}`,
    unitId,
    slot: index + 1,
  })),
} as unknown as IForce;

it('offers a platoon the vehicle of its force, by their slots', async () => {
  const { result } = renderHook(() => useStartRides(force, null));
  await waitFor(
    () =>
      expect(result.current).toEqual({
        'slot-0': ['slot-1'],
        'slot-1': [],
        'slot-3': [],
      }),
    { timeout: 20_000 },
  );
}, 30_000);
