import React from 'react';

import type { GmTacticalCommandId } from '@/lib/interventions';

import { CorrectionSteps, LocationHost } from '../compactBattle/BattleFields';
import { BattleHeading } from '../compactBattle/BattleWindow';

/** Both hosts keep the place beside the unit and scroll the same value rows.
 * Each caller owns its own authority checks, refusal and submission. */
export function GmCorrectionEditor({
  commandId,
  heading,
  actions,
  children,
  before,
  after,
}: React.PropsWithChildren<{
  readonly commandId?: GmTacticalCommandId;
  readonly heading: React.ComponentProps<typeof BattleHeading>;
  readonly actions?: React.ReactNode;
  readonly before?: React.ReactNode;
  readonly after?: React.ReactNode;
}>): React.ReactElement {
  const [open, setOpen] = React.useState<string | null>(null);
  const [location, setLocation] = React.useState<HTMLDivElement | null>(null);
  return (
    <>
      <BattleHeading {...heading}>
        {(commandId === 'gm.set-damage' ||
          commandId === 'gm.set-heat-ammo') && (
          <div data-place-choice="" ref={setLocation} />
        )}
        {actions}
      </BattleHeading>
      <div data-battle-scroll="">
        {before}
        <LocationHost.Provider value={location}>
          <CorrectionSteps.Provider value={{ open, setOpen }}>
            {children}
          </CorrectionSteps.Provider>
        </LocationHost.Provider>
        {after}
      </div>
    </>
  );
}
