/**
 * What happened during a solo order's days is kept on its receipt. Both
 * campaign persistence paths carry it, and a row without it stays without it.
 */
import {
  deserializeCampaignBody,
  serializeCampaign as serializeBody,
} from '@/lib/campaign/persistence/serializeCampaign';
import { createCampaign } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import {
  deserializeCampaign,
  serializeCampaign,
} from '../useCampaignStore.persistence';

const base = createCampaign('Notes', 'mercenary');
const row = {
  id: 'solo-recovery-1',
  type: TransactionType.Expense,
  amount: Money.ZERO,
  date: new Date('3025-02-08T00:00:00.000Z'),
  description: 'Rest for 14 days',
};
const campaign = {
  ...base,
  finances: {
    ...base.finances,
    transactions: [
      { ...row, notes: ['3025-02-01: Ana has deserted.'] },
      { ...row, id: 'solo-recovery-2' },
    ],
  },
};

it.each([
  ['server body', () => deserializeCampaignBody(serializeBody(campaign))],
  [
    'store',
    () =>
      deserializeCampaign(serializeCampaign(campaign), new Map(), new Map()),
  ],
])('%s keeps the notes of a receipt', (_path, roundTrip) => {
  const [noted, plain] = roundTrip().finances.transactions;
  expect(noted.notes).toEqual(['3025-02-01: Ana has deserted.']);
  expect(plain).not.toHaveProperty('notes');
});
