/** Wrecks the employer offers money for, each with its one choice. */
import type { ReactElement } from 'react';

import type {
  BattleLossChoice,
  IBattleLossOffer,
} from '@/types/campaign/BattleLossOffer';

import { Button, Notice } from '@/components/ui';
import { formatCBills } from '@/types/campaign/Money';

export function WreckOffers({
  offers,
  disabled,
  error,
  refusal,
  onChoose,
  className,
}: {
  readonly offers: readonly IBattleLossOffer[];
  readonly disabled: boolean;
  /** What went wrong with the last choice. */
  readonly error?: string;
  /** Why nobody can choose now. */
  readonly refusal?: string;
  readonly onChoose: (unitId: string, choice: BattleLossChoice) => void;
  readonly className?: string;
}): ReactElement | null {
  if (offers.length === 0) return null;
  return (
    <Notice
      tone="warning"
      title="Money or Wreck"
      className={className}
      data-testid="battle-loss-offers"
    >
      <p>
        The employer takes a wreck it pays for. A wreck you keep is yours to
        repair or sell.
      </p>
      <ul className="mt-3 space-y-3">
        {offers.map(({ unitId, unitName, amount }) => (
          <li
            key={unitId}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {unitName}: {formatCBills(amount)}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={disabled}
                aria-label={`Take the Money for ${unitName}`}
                onClick={() => onChoose(unitId, 'money')}
              >
                Take the Money
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                aria-label={`Keep the Wreck of ${unitName}`}
                onClick={() => onChoose(unitId, 'wreck')}
              >
                Keep the Wreck
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {(error ?? refusal) && (
        <p className="mt-3" role={error ? 'alert' : undefined}>
          {error ?? refusal}
        </p>
      )}
    </Notice>
  );
}
