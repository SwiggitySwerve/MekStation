/**
 * The company's own people in enemy hands: who holds them, what the enemy asks
 * and how they come home. The caller pays; `balance` greys out what the company
 * cannot afford, and without it the caller says so in `children`. A choice
 * without a handler has no button.
 */
import type { ReactElement, ReactNode } from 'react';

import type { ICapturedPeopleView } from '@/types/campaign/Prisoner';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

export function CapturedPeoplePanel({
  view: { people, offer },
  busy = false,
  balance = Infinity,
  onPayRansom,
  onBuyBack,
  className,
  children,
}: {
  readonly view: ICapturedPeopleView;
  readonly busy?: boolean;
  readonly balance?: number;
  readonly onPayRansom?: () => void;
  readonly onBuyBack?: (pilotId: string) => void;
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactElement {
  const short = (price: number) =>
    price > balance && (
      <span className="text-text-theme-secondary text-xs">
        Not enough funds
      </span>
    );
  return (
    <CampaignPanel
      title="Captured by the Enemy"
      className={className}
      data-testid="captured-people-card"
      note="Winning the contract brings them home. Until it ends the enemy may ask a ransom at the start of a month; afterwards you can buy them back at any time."
    >
      <div className="space-y-2">
        {offer && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-text-theme-secondary text-sm">
              The enemy asks {formatCBills(offer.amount)} for{' '}
              {offer.pilotIds.length} of {people.length}. The offer lapses at
              the start of next month, or when the contract ends.
            </p>
            {onPayRansom && (
              <>
                {short(offer.amount)}
                <Button
                  disabled={busy || offer.amount > balance}
                  onClick={onPayRansom}
                >
                  Pay Ransom
                </Button>
              </>
            )}
          </div>
        )}
        {children}
        <ul className="space-y-2">
          {people.map(
            ({ pilotId, name, faction, capturedOn, asked, buyBackPrice }) => (
              <CampaignRow
                key={pilotId}
                title={name}
                facts={
                  <>
                    <span>Held by: {faction}</span>
                    <CampaignFact icon="calendar" word="Captured">
                      {formatCampaignDate(capturedOn)}
                    </CampaignFact>
                  </>
                }
                actions={
                  <>
                    {asked && <Badge variant="amber">Ransom Asked</Badge>}
                    {onBuyBack && buyBackPrice !== undefined && (
                      <>
                        {short(buyBackPrice)}
                        <Button
                          aria-label={`Buy Back ${name}`}
                          disabled={busy || buyBackPrice > balance}
                          onClick={() => onBuyBack(pilotId)}
                        >
                          Buy Back for {formatCBills(buyBackPrice)}
                        </Button>
                      </>
                    )}
                  </>
                }
              />
            ),
          )}
        </ul>
      </div>
    </CampaignPanel>
  );
}
