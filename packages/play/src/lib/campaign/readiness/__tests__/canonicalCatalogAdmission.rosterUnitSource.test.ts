import type { ParsedRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import {
  admitCanonicalExactReference,
  readyCanonicalCatalog,
  snapshotFromNodeCatalogIndex,
  snapshotFromUnitsApiPayload,
  UNAVAILABLE_CANONICAL_CATALOG,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

const catalog = readyCanonicalCatalog(['atlas-as7-d']);

function admit(
  parsed: ParsedRosterUnitSource,
  extra: {
    unitRef?: string;
    catalog?: typeof catalog | { status: 'loading' };
  } = {},
) {
  return admitCanonicalExactReference({
    parsed,
    unitRef: extra.unitRef ?? 'atlas-as7-d',
    catalog: extra.catalog ?? catalog,
    unitId: 'u1',
    unitName: 'Atlas',
  });
}

describe('RosterUnitSource and catalog admission', () => {
  it('admits only an exact custom-* combat ref and keeps source mismatches blocked', () => {
    const dual = readyCanonicalCatalog(
      ['atlas-as7-d'],
      ['custom-workbench-atlas'],
    );
    expect(
      admitCanonicalExactReference({
        parsed: parseRosterUnitSource('custom'),
        unitRef: 'custom-workbench-atlas',
        catalog: dual,
        unitId: 'u-custom',
        unitName: 'Custom Atlas',
      }),
    ).toEqual({ admitted: true });
    expect(
      admit(parseRosterUnitSource('custom'), {
        unitRef: 'custom-workbench-atlas',
      }).admitted,
    ).toBe(false);
    expect(
      admitCanonicalExactReference({
        parsed: parseRosterUnitSource('canonical'),
        unitRef: 'custom-workbench-atlas',
        catalog: dual,
        unitId: 'u-mismatch',
        unitName: 'Atlas',
      }),
    ).toMatchObject({
      admitted: false,
      blocker: { code: 'source_ref_mismatch' },
    });
  });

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
