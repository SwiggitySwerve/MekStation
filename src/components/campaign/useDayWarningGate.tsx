/**
 * The one way a screen moves the campaign clock: with nothing to warn about the
 * advance runs at once, otherwise the player is asked first. Days that did not
 * pass because the pilots could not be loaded are offered again.
 */
import Link from 'next/link';
import React, { useCallback, useRef, useState } from 'react';

import type { MaybePromise } from '@/stores/campaign/useCampaignStore.types';
import type { Money } from '@/types/campaign/Money';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import {
  dayAdvanceWarnings,
  type IDayWarning,
} from '@/lib/campaign/dayWarnings';
import { daysAwaitPilotVault } from '@/lib/campaign/processors/pilotVaultReadiness';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';

/** Plays the days; the answer is empty when they did not pass. */
type Advance = (withoutPilotRecords: boolean) => MaybePromise<unknown>;

export interface IDayWarningGate {
  /** Runs `advance` for `days`, at once or after the player confirms. */
  readonly guard: (
    days: number,
    advance: Advance,
    departureFee?: Money,
  ) => void;
  /** Render this on the screen that calls `guard`. */
  readonly dialog: React.ReactElement;
}

export function useDayWarningGate(): IDayWarningGate {
  const store = useCampaignStore();
  // Held in a ref and taken once, so a second press cannot advance twice.
  const held = useRef<Advance | null>(null);
  const [warnings, setWarnings] = useState<readonly IDayWarning[]>([]);
  const [lacksPilots, setLacksPilots] = useState(false);

  const run = useCallback(
    async (advance: Advance, withoutPilotRecords = false): Promise<void> => {
      const passed = await advance(withoutPilotRecords);
      const { campaign } = store.getState();
      if (
        passed ||
        !campaign ||
        usePilotStore.getState().error === null ||
        !daysAwaitPilotVault(campaign, campaignDayStores)
      )
        return;
      held.current = advance;
      setLacksPilots(true);
    },
    [store],
  );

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
        void run(advance);
        return;
      }
      held.current = advance;
      setWarnings(found);
    },
    [store, run],
  );

  const cancel = (): void => {
    held.current = null;
    setWarnings([]);
    setLacksPilots(false);
  };
  const confirm = (withoutPilotRecords = false): void => {
    const advance = held.current;
    cancel();
    if (advance) void run(advance, withoutPilotRecords);
  };

  const dialog = lacksPilots ? (
    <Dialog
      isOpen
      onClose={cancel}
      title="The Pilots Could Not Be Loaded"
      footer={
        <>
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => confirm(true)}>
            Advance Without Pilot Records
          </Button>
          <Button variant="primary" onClick={() => confirm()}>
            Try Again
          </Button>
        </>
      }
    >
      <div
        className="text-text-theme-primary space-y-3 text-sm"
        data-testid="day-lacks-pilots"
      >
        <p>No day has passed. Check the connection and try again.</p>
        <p>
          Without their records the pilots miss training, ageing and awards for
          these days, and they do not get them later. A finished battle waits
          until the pilots load.
        </p>
      </div>
    </Dialog>
  ) : (
    <Dialog
      isOpen={warnings.length > 0}
      onClose={cancel}
      title="Before You Advance"
      footer={
        <>
          <Button variant="secondary" onClick={cancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => confirm()}>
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
