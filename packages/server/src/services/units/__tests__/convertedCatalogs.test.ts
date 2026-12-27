import { publicCatalogFetch } from '@/lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { CanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { logger } from '@/utils/logger';

it('keeps the strict all-family library usable with converted catalogs', async () => {
  const fetch = jest
    .spyOn(global, 'fetch')
    .mockImplementation(publicCatalogFetch());
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  try {
    const browser = await new CanonicalUnitService().getIndex({
      family: 'all',
      strict: true,
    });
    const node = new NodeCanonicalUnitService().getIndexSync({
      family: 'all',
      strict: true,
    });
    expect(browser).toEqual(node);
    expect(browser.find((unit) => unit.id === 'atlas-as7-d')).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    warn.mockRestore();
  }
});
