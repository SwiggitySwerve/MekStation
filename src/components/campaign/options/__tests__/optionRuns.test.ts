import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { allCampaignOptionSections } from '@/types/campaign/options/workingOptions';

import { optionRuns } from '../optionRuns';

const fresh = createDefaultCampaignOptions();

const runsOf = (title: string, changed: Partial<ICampaignOptions> = {}) =>
  optionRuns(
    allCampaignOptionSections({ ...fresh, ...changed }, fresh).find(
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
  const section = allCampaignOptionSections(fresh, fresh).find(
    ({ title }) => title === 'Pay And Upkeep',
  )!;
  expect(pay.map(({ id }) => id)).toEqual(section.fields.map(({ id }) => id));
});

/** Each waiting line of a section, with the options under it. */
const linesOf = (title: string, changed?: Partial<ICampaignOptions>) =>
  runsOf(title, changed)
    .filter(({ fields }) => fields[0].unavailable)
    .map(({ fields }) => [
      fields[0].unavailable,
      fields[0].waitsFor,
      fields.map(({ id }) => id),
    ]);

it('names only the first switch that is off, once for the whole run', () => {
  const pay = linesOf('Pay And Upkeep');
  expect(pay[0]).toEqual([
    'Turn on Salaries By Role first.',
    ['useRoleBasedSalaries'],
    [
      'payForSecondaryRole',
      'overheadPercent',
      'payForFood',
      'payForHousing',
      'standingChangesHousing',
      'useTaxes',
      'taxRate',
      'taxFrequency',
    ],
  ]);
  expect(
    pay.filter(([text]) => /Salaries By Role/.test(`${text}`)),
  ).toHaveLength(1);
  expect(linesOf('Finding Parts')[0]).toEqual([
    'Turn on Search For Ordered Parts first.',
    ['useAcquisitionSystem'],
    expect.arrayContaining([
      'partSearchSkill',
      'partSearchPeople',
      'partSearchWaitDays',
    ]),
  ]);
});

it('names the next switch once the first is on', () => {
  expect(
    linesOf('Pay And Upkeep', {
      useRoleBasedSalaries: true,
      useTaxes: false,
      trackFactionStanding: false,
      payForFood: true,
    }).slice(0, 2),
  ).toEqual([
    [
      'Turn on Faction Standing first.',
      ['trackFactionStanding'],
      ['standingChangesHousing'],
    ],
    ['Turn on Taxes first.', ['useTaxes'], ['taxRate', 'taxFrequency']],
  ]);
  expect(linesOf('Finding Parts', { useAcquisitionSystem: true })[0]).toEqual([
    'Set Who Looks For Parts to a skill first.',
    ['partSearchSkill'],
    ['partSearchPeople'],
  ]);
});
