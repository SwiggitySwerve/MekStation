import { act, renderHook, waitFor } from '@testing-library/react';

import type { IGameSession, IGameUnit } from '@/types/gameplay';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameSide } from '@/types/gameplay';

import { deriveLabelNames } from '../tabletop/labelNames';
import { useNamedBattle, useUnitDesignNames } from '../unitDesignNames';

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

describe('useNamedBattle', () => {
  const units = [
    unit('MechWarrior 1', 'archer-arc-2r'),
    unit('MechWarrior 2', 'archer-arc-2r'),
    unit('MechWarrior 3', 'atlas-as7-d'),
  ];
  const battle = (contractId: string | null) =>
    ({ config: { contractId }, units }) as unknown as IGameSession;

  it('names the units of a contract battle for the map, not in the recording', async () => {
    getById.mockResolvedValue({ chassis: 'Archer', model: 'ARC-2R' } as never);
    const recorded = battle('contract-1');
    const { result } = renderHook(() => useNamedBattle(recorded));
    await waitFor(() =>
      expect(result.current.units.map(({ name }) => name)).toEqual([
        'Archer ARC-2R (MechWarrior 1)',
        'Archer ARC-2R (MechWarrior 2)',
        'Atlas AS7-D (MechWarrior 3)',
      ]),
    );
    const labels = deriveLabelNames(
      result.current.units.map(({ id, name, unitRef }) => ({
        unitId: id,
        name,
        designation: unitRef,
        side: GameSide.Player,
      })),
    );
    expect([...labels.values()].map(({ full }) => full)).toEqual([
      'Archer 1',
      'Archer 2',
      'Atlas',
    ]);
    expect(recorded.units.map(({ name }) => name)).toEqual([
      'MechWarrior 1',
      'MechWarrior 2',
      'MechWarrior 3',
    ]);
  });

  it('asks nothing again when an update brings a new list of the same units', async () => {
    getById.mockResolvedValue({ chassis: 'Archer', model: 'ARC-2R' } as never);
    const { result, rerender } = renderHook(useNamedBattle, {
      initialProps: battle('contract-1'),
    });
    await waitFor(() =>
      expect(result.current.units[0].name).toContain('Archer'),
    );
    rerender({ ...battle('contract-1'), units: [...units] });
    expect(result.current.units[0].name).toContain('Archer');
    expect(getById).toHaveBeenCalledTimes(1);
  });

  it('leaves every other battle as it is', () => {
    const recorded = battle(null);
    const { result } = renderHook(() => useNamedBattle(recorded));
    expect(result.current).toBe(recorded);
    expect(getById).not.toHaveBeenCalled();
  });
});
