/** Which units of a force are sent to a battle that is settled unplayed. */
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';

import { CampaignFact } from '@/components/campaign/CampaignRow';
import { UnitReadinessReasons } from '@/components/campaign/missionLaunchReadinessPanel';
import { Checkbox, Notice } from '@/components/ui';

export function SettleUnitList({
  projection,
  locked,
  note,
  onToggle,
}: {
  readonly projection: IMissionReadinessProjection;
  /** Nothing can be changed: the battle runs or has started. */
  readonly locked: boolean;
  /** A sentence about the selection as a whole. */
  readonly note: string;
  readonly onToggle: (unitId: string) => void;
}): React.ReactElement {
  return (
    <fieldset className="mt-3">
      <legend className="text-text-theme-primary font-semibold">
        Units to Send
      </legend>
      {/* The list scrolls, so the sentence below it stays in view. */}
      <ul className="mt-1 max-h-[40dvh] space-y-2 overflow-y-auto p-1">
        {projection.units.map(
          ({ unit, selected, committed, status, pilotName, reasons }) => (
            <li key={unit.unitId}>
              <Checkbox
                checked={selected}
                // A ticked unit that can no longer go can still be taken off.
                disabled={
                  locked || committed || (status === 'blocked' && !selected)
                }
                onChange={() => onToggle(unit.unitId)}
                label={
                  <span className="flex min-w-0 flex-wrap items-center gap-x-3">
                    <span className="text-text-theme-primary font-semibold">
                      {unit.unitName}
                    </span>
                    <CampaignFact icon="pilot" word="Pilot">
                      {pilotName ?? 'Unassigned'}
                    </CampaignFact>
                    {committed && (
                      <CampaignFact icon="clock" word="Arrival">
                        Already Sent
                      </CampaignFact>
                    )}
                  </span>
                }
              />
              <div className="pl-6">
                <UnitReadinessReasons unitId={unit.unitId} reasons={reasons} />
              </div>
            </li>
          ),
        )}
      </ul>
      <Notice tone="warning" className="mt-2">
        {note}
      </Notice>
    </fieldset>
  );
}
