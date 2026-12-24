import { act, renderHook, waitFor } from '@testing-library/react';

import type { IGameUnit } from '@/types/gameplay';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';

import { useUnitDesignNames } from '../unitDesignNames';

const unit = (name: string, unitRef: string, own?: object) =>
  ({
    id: `id-${name}`,
    name,
    unitRef,
    customUnitDefinition: own,
  }) as unknown as IGameUnit;

function namesOf(units: readonly IGameUnit[]) {
  const { result } = renderHook(() => useUnitDesignNames(units));
  return () => units.map((one) => result.current(one));
}

const getById = jest.spyOn(getCanonicalUnitService(), 'getById');
beforeEach(() => {
  getById.mockReset().mockResolvedValue(null);
});

it('names stock and own designs without asking the catalog', () => {
  const names = namesOf([
    unit('Ari Voss', 'atlas-as7-d'),
    unit('locust-lct-1v', 'locust-lct-1v'),
    unit('Atlas AS7-D', 'atlas-as7-d'),
    unit('Mara Quint', 'custom-1', { chassis: 'Marauder', model: 'MAD-X' }),
    unit('Lena Sol', 'custom-2', { chassis: 'Griffin', variant: 'GRF-X' }),
  ]);
  expect(names()).toEqual([
    'Atlas AS7-D (Ari Voss)',
    'Locust LCT-1V',
    'Atlas AS7-D',
    'Marauder MAD-X (Mara Quint)',
    'Griffin GRF-X (Lena Sol)',
  ]);
  expect(getById).not.toHaveBeenCalled();
});

it('asks the catalog once for each other design', async () => {
  // A stock design's file has "model".
  getById.mockResolvedValue({ chassis: 'Archer', model: 'ARC-2R' } as never);
  const names = namesOf([
    unit('Lena Sol', 'archer-arc-2r'),
    unit('Tom Reyes', 'archer-arc-2r'),
  ]);
  await waitFor(() =>
    expect(names()).toEqual([
      'Archer ARC-2R (Lena Sol)',
      'Archer ARC-2R (Tom Reyes)',
    ]),
  );
  expect(getById).toHaveBeenCalledTimes(1);
});

it('keeps the other names when one design fails to load or is unknown', async () => {
  getById.mockImplementation(async (ref) => {
    if (ref === 'broken') throw new Error('offline');
    return ref === 'gone'
      ? null
      : ({ chassis: 'Archer', model: 'ARC-2R' } as never);
  });
  const names = namesOf([
    unit('Ari Voss', 'broken'),
    unit('Lena Sol', 'archer-arc-2r'),
    unit('Tom Reyes', 'gone'),
  ]);
  await waitFor(() =>
    expect(names()).toEqual([undefined, 'Archer ARC-2R (Lena Sol)', undefined]),
  );
  await act(async () => {});
});
