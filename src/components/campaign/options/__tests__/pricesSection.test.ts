/** What the filters leave of the price table. */
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { priceCellId } from '@/types/campaign/options/priceGroups';
import { allCampaignOptionSections } from '@/types/campaign/options/workingOptions';

import { NO_FILTERS, type IOptionFilters } from '../optionFilters';
import { PRICES_TITLE, priceTableView } from '../pricesSection';

const options = {
  ...createDefaultCampaignOptions(),
  priceGroups: { [priceCellId('dropShip', 'clan')]: { multiplier: 2 } },
};
const fields = allCampaignOptionSections(options).find(
  ({ title }) => title === PRICES_TITLE,
)!.fields;
const only = (filters: Partial<IOptionFilters>): string[] | undefined => {
  const view = priceTableView(fields, options, { ...NO_FILTERS, ...filters });
  return view?.only && [...view.only];
};

it('keeps the groups with a value of their own under Changed', () => {
  expect(only({ show: 'changed' })).toEqual(['dropShip']);
  expect(
    priceTableView(fields, options, {
      ...NO_FILTERS,
      show: 'changed',
      tech: 'innerSphere',
    }),
  ).toBeUndefined();
});

it('shows the two root rows for a search that names no group', () => {
  expect(only({ search: 'clan' })).toEqual(['units', 'equipment']);
  expect(only({ search: 'dropships' })).toBeUndefined();
  expect(
    priceTableView(fields, options, { ...NO_FILTERS, search: 'zzzz' }),
  ).toBeUndefined();
});
