/**
 * The one way a screen moves the campaign clock: with nothing to warn about the
 * advance runs at once, otherwise the player is asked first.
 */
import Link from 'next/link';
import React, { useCallback, useRef, useState } from 'react';

import type { Money } from '@/types/campaign/Money';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import {
  dayAdvanceWarnings,
  type IDayWarning,
} from '@/lib/campaign/dayWarnings';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export interface IDayWarningGate {
  /** Runs `advance` for `days`, at once or after the player confirms. */
  readonly guard: (
    days: number,
    advance: () => void,
    departureFee?: Money,
  ) => void;
  /** Render this on the screen that calls `guard`. */
  readonly dialog: React.ReactElement;
}

export function useDayWarningGate(): IDayWarningGate {
  const store = useCampaignStore();
  // Held in a ref and taken once, so a second press cannot advance twice.
  const held = useRef<(() => void) | null>(null);
  const [warnings, setWarnings] = useState<readonly IDayWarning[]>([]);

  const guard = useCallback<IDayWarningGate['guard']>(
    (days, advance, departureFee) => {
      const { campaign, pendingBattleOutcomes } = store.getState();
      // A co-op guest cannot advance; the store refuses and says so.
      const found =
        !campaign || campaign.coopSession?.mode === 'guest'
          ? []
          : dayAdvanceWarnings(campaign, days, {
              stores: campaignDayStores,
              queuedOutcomes: pendingBattleOutcomes,
              departureFee,
            });
      if (found.length === 0) {
        advance();
        return;
      }
      held.current = advance;
      setWarnings(found);
    },
    [store],
  );

  const cancel = (): void => {
    held.current = null;
    setWarnings([]);
  };
  const confirm = (): void => {
    const advance = held.current;
    cancel();
    advance?.();
  };

  const dialog = (
    <Dialog
      isOpen={warnings.length > 0}
      onClose={cancel}
      title="Before You Advance"
      footer={
        <>
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={confirm}>
            Advance Anyway
          </Button>
        </>
      }
    >
      <ul className="space-y-3" data-testid="day-warnings">
        {warnings.map((warning) => (
          <li key={warning.id} className="text-text-theme-primary text-sm">
            <p>{warning.text}</p>
            {warning.href && (
              <Link
                prefetch={false}
                href={warning.href}
                onClick={cancel}
                className="text-accent inline-flex min-h-[32px] items-center underline"
              >
                {warning.linkLabel ?? 'Open'}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );

  return { guard, dialog };
}
