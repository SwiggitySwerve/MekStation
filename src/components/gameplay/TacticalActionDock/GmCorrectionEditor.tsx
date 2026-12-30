import React from 'react';

import type { GmTacticalCommandId } from '@/lib/interventions';

import { roundWording } from '../battleLog/roundLabel';
import { CorrectionSteps, LocationHost } from '../compactBattle/BattleFields';
import scrollStyles from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
import { BattleHeading } from '../compactBattle/BattleWindow';

/** Keep the battle's full refusal available without repeating it in the form. */
export function correctionReason(reason?: string): React.ReactNode {
  if (reason !== 'Change what the attack did. This is how it stands.')
    return reason && roundWording(reason);
  return (
    <>
      <span aria-hidden="true" title={reason}>
        No change yet
      </span>
      <span className="sr-only">{reason}</span>
    </>
  );
}

/** Both hosts keep the damage location beside the unit and scroll the same value rows.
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
        {commandId === 'gm.set-damage' && (
          <div data-place-choice="" ref={setLocation} />
        )}
        {actions}
      </BattleHeading>
      <div className={scrollStyles.gmFields} data-gm-fields="">
        <BattleScrollRim className={scrollStyles.rim} />
        <div data-battle-scroll="">
          {/* Keep one observed body while the host replaces the fields. */}
          <div>
            {before}
            <LocationHost.Provider value={location}>
              <CorrectionSteps.Provider value={{ open, setOpen }}>
                {children}
              </CorrectionSteps.Provider>
            </LocationHost.Provider>
            {after}
          </div>
        </div>
      </div>
    </>
  );
}
