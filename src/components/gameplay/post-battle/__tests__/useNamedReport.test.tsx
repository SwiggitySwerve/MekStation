/** Result pages name a unit by its design and its pilot in brackets. */
import { renderHook, waitFor } from '@testing-library/react';

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';

import { useNamedReport } from '../useNamedReport';

const units = [
  { id: 'a', name: 'Ari Voss', unitRef: 'atlas-as7-d' },
  { id: 'b', name: 'Lena Sol', unitRef: 'archer-arc-2r' },
  { id: 'c', name: 'locust-lct-1v', unitRef: 'locust-lct-1v' },
  { id: 'd', name: 'Tom Reyes', unitRef: 'custom-gone' },
  {
    id: 'e',
    name: 'Mara Quint',
    unitRef: 'custom-1',
    customUnitDefinition: { chassis: 'Marauder', model: 'MAD-3R-Custom-2' },
  },
];
const report = {
  units: units.map(({ id, name }) => ({ unitId: id, designation: name })),
  log: [{ type: 'game_created', payload: { units } }],
} as unknown as IPostBattleReport;

it('names stock, looked-up and custom designs, and keeps an unknown one', async () => {
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation(async (ref) =>
      ref === 'archer-arc-2r'
        ? ({ chassis: 'Archer', model: 'ARC-2R' } as never)
        : null,
    );
  const { result } = renderHook(() => useNamedReport(report));
  await waitFor(() =>
    expect(result.current.units.map((unit) => unit.designation)).toEqual([
      'Atlas AS7-D (Ari Voss)',
      'Archer ARC-2R (Lena Sol)',
      'Locust LCT-1V',
      'Tom Reyes',
      'Marauder MAD-3R-Custom-2 (Mara Quint)',
    ]),
  );
});
