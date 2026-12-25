import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { financialYearEndedBefore } from '../financialYear';

/** Name, first and last day of the year that ended before `day`. */
function ended(financialYear: ICampaignOptions['financialYear'], day: string) {
  const year = financialYearEndedBefore({ financialYear }, new Date(day));
  return (
    year && [
      year.name,
      ...[year.from, year.to].map((date) => date.toISOString().slice(0, 10)),
    ]
  );
}

it.each([
  ['semiannual', '3025-07-01', ['3025 Jan - Jun', '3025-01-01', '3025-06-30']],
  ['semiannual', '3026-01-01', ['3025 Jul - Dec', '3025-07-01', '3025-12-31']],
  ['annual', '3026-01-01', ['3025', '3025-01-01', '3025-12-31']],
  ['calendar', '3026-01-01', ['3025', '3025-01-01', '3025-12-31']],
  [undefined, '3026-01-01', ['3025', '3025-01-01', '3025-12-31']],
  ['biennial', '3026-01-01', ['3024 - 3025', '3024-01-01', '3025-12-31']],
  ['quinquennial', '3030-01-01', ['3025 - 3029', '3025-01-01', '3029-12-31']],
  ['decennial', '3030-01-01', ['3020 - 3029', '3020-01-01', '3029-12-31']],
] as const)('%s ends before %s', (length, day, expected) => {
  expect(ended(length, day)).toEqual(expected);
});

it.each([
  ['annual', '3025-07-01'],
  ['annual', '3026-01-02'],
  ['semiannual', '3025-04-01'],
  ['biennial', '3025-01-01'],
  ['quinquennial', '3026-01-01'],
  ['decennial', '3025-01-01'],
  ['forever', '3030-01-01'],
] as const)('%s does not end before %s', (length, day) => {
  expect(ended(length, day)).toBeUndefined();
});
