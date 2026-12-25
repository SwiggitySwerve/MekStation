import type { quoteRefit } from '@/stores/campaign/campaignRefitActions';

import { formatCBills } from '@/types/campaign/Money';

/** What a refit costs, where its parts come from and what it waits for. */
export function RefitQuoteLines({
  quote,
}: {
  readonly quote: NonNullable<ReturnType<typeof quoteRefit>>;
}): React.ReactElement {
  return (
    <>
      <p
        className={`mt-0.5 text-xs ${quote.refusal ? 'text-rose-200' : 'text-text-theme-primary'}`}
        data-testid="campaign-refit-price"
      >
        {quote.refusal ??
          (quote.price === 0
            ? 'This refit is free.'
            : `This refit costs ${formatCBills(quote.price)}, paid when you order it.`)}
      </p>
      {quote.onTheWay.length ? (
        <p
          className="text-text-theme-primary mt-0.5 text-xs"
          data-testid="campaign-refit-on-the-way"
        >
          Already on the way to your stores: {partList(quote.onTheWay)}.
        </p>
      ) : null}
      {!quote.refusal && quote.toBuy.length + quote.onTheWay.length > 0 ? (
        <p
          className="text-text-theme-primary mt-0.5 text-xs"
          data-testid="campaign-refit-delivery"
        >
          {quote.toBuy.length === 0
            ? 'Work starts when they have arrived.'
            : quote.onTheWay.length === 0
              ? 'Work starts when the parts you buy have arrived.'
              : 'Work starts when these and the parts you buy have arrived.'}
        </p>
      ) : null}
      {!quote.refusal && quote.leftOver.length > 0 ? (
        <p
          className="text-text-theme-primary mt-0.5 text-xs"
          data-testid="campaign-refit-left-over"
        >
          Armor and ammunition are bought in whole lots. Left over for your
          stores:{' '}
          {partList(
            quote.leftOver.map(({ partName, quantity }) => ({
              name: partName,
              quantity,
            })),
          )}
          .
        </p>
      ) : null}
      {!quote.refusal && quote.barred.length > 0 ? (
        <p
          className="mt-0.5 text-xs text-amber-200"
          data-testid="campaign-refit-barred"
        >
          This campaign finds no extinct parts, and nobody makes{' '}
          {quote.barred.join(', ')} now. Work would wait until you cancel the
          refit.
        </p>
      ) : null}
      {quote.target !== undefined ? (
        <p
          className="text-text-theme-primary mt-0.5 text-xs"
          data-testid="campaign-refit-check"
        >
          {quote.target > 12
            ? 'This work is beyond your technicians: it has to be done twice.'
            : `At the end a technician must roll ${Math.max(3, quote.target)} or more on two dice. A failed roll means doing the work once more.`}
        </p>
      ) : null}
      {quote.fromStores.length ? (
        <p
          className="text-text-theme-primary mt-0.5 text-xs"
          data-testid="campaign-refit-stores"
        >
          From your stores: {partList(quote.fromStores)}.
        </p>
      ) : null}
    </>
  );
}

const partList = (
  parts: readonly { readonly name: string; readonly quantity: number }[],
): string =>
  parts
    .map(({ name, quantity }) =>
      quantity > 1 ? `${quantity} × ${name}` : name,
    )
    .join(', ');
