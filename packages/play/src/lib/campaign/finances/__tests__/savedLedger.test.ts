import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { serializeFinances } from '@/lib/campaign/persistence/serializeCampaign';
import { Money } from '@/types/campaign/Money';

import { preservesSavedLedger } from '../savedLedger';

const { finances } = buildPopulatedCampaign();
const [income, expense] = finances.transactions;
const saved = serializeFinances(finances).transactions;

describe('preserving saved payments', () => {
  it('allows new entries and descriptions in both the live and serialized campaign', () => {
    const extended = [
      { ...income, description: 'New label' },
      expense,
      { ...expense, id: 'another-payment' },
    ];
    expect(preservesSavedLedger(saved, extended)).toBe(true);
    expect(
      preservesSavedLedger(
        saved,
        serializeFinances({ ...finances, transactions: extended }).transactions,
      ),
    ).toBe(true);
  });

  it.each([
    ['missing', [income]],
    ['reordered', [expense, income]],
    ['another id', [income, { ...expense, id: 'another-payment' }]],
    ['another type', [income, { ...expense, type: income.type }]],
    [
      'one cent more',
      [income, { ...expense, amount: expense.amount.add(new Money(0.01)) }],
    ],
  ] as const)('rejects a saved payment that is %s', (_what, changed) => {
    const serialized = serializeFinances({
      ...finances,
      transactions: [...changed],
    });
    expect(preservesSavedLedger(saved, changed)).toBe(false);
    expect(preservesSavedLedger(saved, serialized.transactions)).toBe(false);
  });
});
