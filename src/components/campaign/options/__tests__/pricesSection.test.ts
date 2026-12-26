/** What the filters leave of the price table. */
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { priceCellId } from '@/types/campaign/options/priceGroups';
import {
  allCampaignOptionSections,
  type ICampaignOptionState,
} from '@/types/campaign/options/workingOptions';

import { NO_FILTERS, type IOptionFilters } from '../optionFilters';
import {
  PRICES_TITLE,
  priceTableView,
  withShownQuality,
} from '../pricesSection';

const options = {
  ...createDefaultCampaignOptions(),
  priceGroups: { [priceCellId('dropShip', 'clan')]: { multiplier: 2 } },
};
const fields = allCampaignOptionSections(
  options,
  createDefaultCampaignOptions(),
).find(({ title }) => title === PRICES_TITLE)!.fields;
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

describe('withShownQuality', () => {
  const field = {
    id: 'usedPriceQualityA',
    value: 0.1,
    meta: {
      label: 'Used Price, Quality A',
      description: 'What something of quality A sells for.',
    },
  } as unknown as ICampaignOptionState;

  it('turns the letter in the words and keeps the setting and its value', () => {
    expect(withShownQuality(field, undefined)).toBe(field);
    const turned = withShownQuality(field, true);
    expect(turned).toMatchObject({ id: 'usedPriceQualityA', value: 0.1 });
    expect(turned.meta).toMatchObject({
      label: 'Used Price, Quality F',
      description: 'What something of quality F sells for.',
    });
  });
});
