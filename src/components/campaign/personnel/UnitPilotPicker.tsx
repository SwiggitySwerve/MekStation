/** Where "Assign pilot" on a blocked unit leads: pick a free pilot for it. */
import React, { useState } from 'react';

import { Button, Card } from '@/components/ui';
import { canTakeSeat } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { assignCampaignPilot } from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

export function UnitPilotPicker({
  unitId,
}: {
  readonly unitId: string;
}): React.ReactElement | null {
  const { units, pilots, getUnitReadiness } = useCampaignRosterStore();
  const [error, setError] = useState<string | null>(null);
  const unit = units.find((entry) => entry.unitId === unitId);
  if (!unit) return null;

  const seated = pilots.find((pilot) => pilot.pilotId === unit.pilotId);
  const isDestroyed = (id: string) => getUnitReadiness(id) === 'Destroyed';
  const free = pilots.filter(
    (pilot) =>
      isRosterPilotDeployable(pilot) &&
      canTakeSeat({ units, pilots }, pilot.pilotId, isDestroyed),
  );
  const wreckOf = (pilotId: string) =>
    units.find((entry) => entry.pilotId === pilotId)?.unitName;

  return (
    <Card className="mb-4 space-y-3 p-4" data-testid="unit-pilot-picker">
      {seated ? (
        <p role="status" className="text-text-theme-primary text-sm">
          {seated.pilotName} is assigned to {unit.unitName}.
        </p>
      ) : (
        <>
          <h2 className="text-text-theme-primary text-base font-semibold">
            Assign a Pilot to {unit.unitName}
          </h2>
          {free.length === 0 ? (
            <p className="text-text-theme-secondary text-sm">
              No fit pilot is free. Select a pilot below and unassign them from
              their unit first.
            </p>
          ) : (
            <ul className="space-y-2">
              {free.map((pilot) => (
                <li
                  key={pilot.pilotId}
                  className="border-border-theme-subtle flex items-center justify-between rounded border p-2"
                >
                  <span className="text-text-theme-secondary text-sm">
                    {pilot.pilotName}
                    {wreckOf(pilot.pilotId) &&
                      ` · ${wreckOf(pilot.pilotId)} Destroyed`}
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    aria-label={`Assign ${pilot.pilotName}`}
                    onClick={() =>
                      setError(
                        assignCampaignPilot(unitId, pilot.pilotId).reason ??
                          null,
                      )
                    }
                    data-testid={`assign-pilot-${pilot.pilotId}`}
                  >
                    Assign
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
