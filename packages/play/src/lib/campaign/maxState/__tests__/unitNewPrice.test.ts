/**
 * The bundled price list gives each unit market design the price the market
 * writes down for it, so compensation and purchase agree.
 */
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';

import { catalogEntry } from '../../markets/__tests__/unitMarketCatalog.test-helpers';
import { unitNewPrice } from '../unitNewPrice';

it.each(UNIT_MARKET_DESIGNS)('prices $name', (design) => {
  expect(unitNewPrice(catalogEntry(design).file)?.cBills).toBe(design.baseCost);
});

it('has no price for a support vehicle or for no design', () => {
  expect(
    unitNewPrice({ tonnage: 60, unitType: 'Support Vehicle' }),
  ).toBeUndefined();
  expect(unitNewPrice(null)).toBeUndefined();
});
