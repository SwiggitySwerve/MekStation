import { resolveNodeCanonicalUnitStats } from '@/services/forces/ForceRepository.helpers.server';
import {
  fixture,
  index,
  load,
} from '@/utils/construction/__tests__/bvAdapter.catalog.test-helpers';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { calculateUnitBV as ownerBV } from '@/utils/construction/mechBV/calculator';

describe('force BV source parity', () => {
  it.each([
    'scorpion-scp-1n',
    'arion-unknown',
    'atlas-as7-d',
    'phoenix-hawk-pxh-1',
  ])('%s retains the editor and gate inputs', (id) => {
    const raw = fixture(id);
    const expected = ownerBV(
      { ...raw, id } as Parameters<typeof ownerBV>[0],
      id,
    ).bv;
    expect(calculateUnitBV(raw)).toBe(expected);
    expect(resolveNodeCanonicalUnitStats(id)?.bv).toBe(expected);
  });

  it('gives every catalog mech a finite positive force BV equal to the gate', () => {
    const failures = index.units.flatMap((entry) => {
      const raw = load(entry);
      const actual = resolveNodeCanonicalUnitStats(entry.id)?.bv;
      const expected = ownerBV(
        raw as Parameters<typeof ownerBV>[0],
        entry.id,
      ).bv;
      return actual !== undefined &&
        Number.isFinite(actual) &&
        actual > 0 &&
        actual === expected &&
        calculateUnitBV(raw) === actual
        ? []
        : [{ id: entry.id, actual, expected }];
    });
    expect(failures).toEqual([]);
  }, 120_000);
});
