import {
  snapshotFromNodeCatalogIndex,
  snapshotFromUnitsApiPayload,
  UNAVAILABLE_CANONICAL_CATALOG,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

describe('RosterUnitSource and catalog admission', () => {
  it('parses legacy/valid/invalid sources and fail-closed catalogs', () => {
    const persisted = { unitSource: 'stock' as unknown };
    expect(parseRosterUnitSource(undefined)).toEqual({
      kind: 'legacy',
      source: 'canonical',
    });
    expect(parseRosterUnitSource('custom')).toEqual({
      kind: 'valid',
      source: 'custom',
    });
    expect(parseRosterUnitSource(persisted.unitSource).kind).toBe('invalid');
    expect(persisted.unitSource).toBe('stock');
    expect(
      snapshotFromUnitsApiPayload({
        success: true,
        data: [{ id: 'atlas-as7-d' }],
      }),
    ).toMatchObject({ status: 'ready' });
    expect(snapshotFromUnitsApiPayload({ success: true, data: [] })).toBe(
      UNAVAILABLE_CANONICAL_CATALOG,
    );
    expect(
      snapshotFromNodeCatalogIndex(() => {
        throw new Error('missing');
      }),
    ).toBe(UNAVAILABLE_CANONICAL_CATALOG);
  });
});
