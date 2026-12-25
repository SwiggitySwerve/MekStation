import { isValidCatalogBV } from '@/services/units/catalogBVReport';
import { isValidCatalogBV as nodeIsValidCatalogBV } from '@/services/units/nodeCatalogBV';

describe('catalogBVReport — pure browser-safe shared owner', () => {
  it('acts as the single function owner re-exported by Node callers', () => {
    expect(nodeIsValidCatalogBV).toBe(isValidCatalogBV);
  });
});
