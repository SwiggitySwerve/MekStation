/**
 * The hiring market on the solo desk. It lists the offers the server sent and
 * returns the id of the chosen one; price and person stay with the server.
 */
import type { ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { HiringPanel } from '@/components/campaign/command/HiringPanel';
import { Disclosure } from '@/components/ui/Disclosure';

const BUSY = 'Wait for the campaign to answer.';

export function SoloHiringPanel({
  desk,
  busy,
  onHire,
}: {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onHire: (offerId: string) => void;
}): ReactElement | null {
  const { hiring } = desk;
  if (!hiring) return null;
  return (
    <CampaignPanel
      title="Hiring"
      note="A recruit joins as a reserve. New candidates arrive as days pass."
      data-testid="solo-hiring"
    >
      {hiring.length === 0 ? (
        <p className="text-text-theme-secondary text-sm">
          Nobody is looking for work today.
        </p>
      ) : (
        <Disclosure title={`Candidates (${hiring.length})`}>
          {busy && (
            <p id="market-blocked-reason" className="sr-only">
              {BUSY}
            </p>
          )}
          <HiringPanel
            candidates={hiring}
            onHire={onHire}
            blockedReason={busy ? BUSY : undefined}
          />
        </Disclosure>
      )}
    </CampaignPanel>
  );
}
