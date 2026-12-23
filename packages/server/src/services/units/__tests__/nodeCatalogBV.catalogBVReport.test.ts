import * as prewarmerHelpers from '@/services/encounter/bvCatalogPrewarmer.helpers';
import {
  buildBVReportLookupFromJson,
  buildBVReportLookupFromReport,
  isValidCatalogBV,
  lookupReportedBV,
  normalizeValidBV,
  parseBVReportJson,
  resolveCatalogEntryIdentity,
  resolveExplicitReportPath,
} from '@/services/units/catalogBVReport';
import { isValidCatalogBV as nodeIsValidCatalogBV } from '@/services/units/nodeCatalogBV';

describe('catalogBVReport — pure browser-safe shared owner', () => {
  it('acts as the single function owner re-exported by both Node and prewarmer callers', () => {
    expect(nodeIsValidCatalogBV).toBe(isValidCatalogBV);
    expect(prewarmerHelpers.normalizeValidBV).toBe(normalizeValidBV);
    expect(prewarmerHelpers.resolveExplicitReportPath).toBe(
      resolveExplicitReportPath,
    );
    expect(prewarmerHelpers.resolveCatalogEntryIdentity).toBe(
      resolveCatalogEntryIdentity,
    );
    expect(prewarmerHelpers.buildBVReportLookupFromReport).toBe(
      buildBVReportLookupFromReport,
    );
    expect(prewarmerHelpers.buildBVReportLookupFromJson).toBe(
      buildBVReportLookupFromJson,
    );
    expect(prewarmerHelpers.parseBVReportJson).toBe(parseBVReportJson);
    expect(prewarmerHelpers.lookupReportedBV).toBe(lookupReportedBV);
  });
});
