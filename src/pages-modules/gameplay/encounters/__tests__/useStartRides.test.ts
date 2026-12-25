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

it.each([
  ['the vehicle of its force, by their slots', undefined, ['slot-1']],
  ['no vehicle that a campaign sends later', { 'slot-1': 3 }, []],
  ['no way to come earlier than its campaign says', { 'slot-0': 3 }, []],
  ['a vehicle that comes with it', { 'slot-0': 3, 'slot-1': 3 }, ['slot-1']],
])(
  'offers a platoon %s',
  async (_what, arrivals, offered) => {
    const { result } = renderHook(() => useStartRides(force, null, arrivals));
    await waitFor(
      () =>
        expect(result.current).toEqual({
          'slot-0': offered,
          'slot-1': [],
          'slot-3': [],
        }),
      { timeout: 20_000 },
    );
  },
  30_000,
);
