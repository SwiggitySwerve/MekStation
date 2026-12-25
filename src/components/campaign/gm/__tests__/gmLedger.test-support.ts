/** Shared by the GM ledger tests: a charge to reverse, and the GM's clicks. */

import { fireEvent, screen } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { Money } from '@/types/campaign/Money';
import { TransactionType } from '@/types/campaign/Transaction';

/** `campaign` with one 2,500 C-bill charge in its finances. */
export function withCharge<T extends ICampaign>(campaign: T): T {
  return {
    ...campaign,
    finances: {
      ...campaign.finances,
      transactions: [
        {
          id: 'tx-charge',
          type: TransactionType.PartPurchase,
          amount: new Money(2_500),
          date: new Date('3025-01-01T00:00:00.000Z'),
          description: 'Merchant parts charge',
        },
      ],
    },
  };
}

/** Choose a correction type, write a reason and ask for the preview. */
export function previewCorrection(type: string = 'funds'): void {
  fireEvent.change(screen.getByTestId('gm-ledger-correction-type'), {
    target: { value: type },
  });
  if (type === 'time') {
    fireEvent.change(screen.getByTestId('gm-ledger-days'), {
      target: { value: '2' },
    });
  }
  if (type === 'unit-condition') {
    const ready = screen.getByTestId<HTMLInputElement>('gm-ledger-set-ready');
    if (!ready.checked) fireEvent.click(ready);
  }
  fireEvent.change(screen.getByTestId('gm-ledger-reason'), {
    target: { value: 'Table ruling' },
  });
  fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
}
