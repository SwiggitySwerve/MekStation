import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { allCampaignOptionSections } from '@/types/campaign/options/workingOptions';

import { optionRuns } from '../optionRuns';

const runsOf = (title: string) =>
  optionRuns(
    allCampaignOptionSections(createDefaultCampaignOptions()).find(
      (section) => section.title === title,
    )!.fields,
  );

it('says once what a whole section waits for', () => {
  const runs = runsOf('Stock Levels');
  expect(runs).toHaveLength(1);
  expect(runs[0].fields).toHaveLength(13);
  expect(runs[0].waits).toEqual({
    text: 'Turn on Restock Stores first.',
    for: ['restockParts'],
  });
});

it('keeps the switch itself out of the run, and every option in order', () => {
  const [first, ...rest] = runsOf('Unit Market');
  expect(first).toEqual({
    fields: [expect.objectContaining({ id: 'unitMarketMethod' })],
  });
  expect(rest).toHaveLength(1);
  const pay = runsOf('Pay And Upkeep').flatMap(({ fields }) => fields);
  const section = allCampaignOptionSections(
    createDefaultCampaignOptions(),
  ).find(({ title }) => title === 'Pay And Upkeep')!;
  expect(pay.map(({ id }) => id)).toEqual(section.fields.map(({ id }) => id));
});
