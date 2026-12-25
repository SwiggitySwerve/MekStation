/**
 * Captured people on the solo desk, ours and the enemy's. The server sends who
 * they are and what they cost; the choice goes back by name.
 */
import type { ReactElement } from 'react';

import type { SoloHeldPeopleChoice } from '@/types/campaign/SoloHeldPeople';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CapturedPeoplePanel } from '@/components/campaign/personnel/CapturedPeoplePanel';
import { PrisonersPanel } from '@/components/campaign/personnel/PrisonersPanel';

export function SoloHeldPeoplePanels({
  desk: { captured, prisoners, balance },
  busy,
  onDecide,
}: {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onDecide: (choice: SoloHeldPeopleChoice) => void;
}): ReactElement {
  const offeredOn = prisoners?.offer?.offeredOn;
  const recruit = (prisonerId: string) =>
    onDecide({ kind: 'Recruit', prisonerId });
  return (
    <>
      {captured && (
        <CapturedPeoplePanel
          view={captured}
          busy={busy}
          balance={balance}
          onPayRansom={() => onDecide({ kind: 'PayRansom' })}
          onBuyBack={(pilotId) => onDecide({ kind: 'BuyBack', pilotId })}
        />
      )}
      {prisoners && (
        <PrisonersPanel
          view={prisoners}
          busy={busy}
          onAcceptRansom={
            offeredOn === undefined
              ? undefined
              : () => onDecide({ kind: 'AcceptRansom', offeredOn })
          }
          onRelease={(prisonerId) => onDecide({ kind: 'Release', prisonerId })}
          onRecruit={recruit}
          onTakeIntoService={recruit}
        />
      )}
    </>
  );
}
