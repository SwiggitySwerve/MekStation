/** Where "Assign pilot" on a blocked unit leads: pick a free pilot for it. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, Notice } from '@/components/ui';
import {
  hasCrewTrade,
  otherTradesNote,
} from '@/lib/campaign/personnel/crewTrade';
import { canTakeSeat } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { assignCampaignPilot } from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function UnitPilotPicker({
  unitId,
}: {
  readonly unitId: string;
}): React.ReactElement | null {
  const { units, pilots, getUnitReadiness } = useCampaignRosterStore();
  const trade = useStore(
    useCampaignStore(),
    (state) => state.campaign?.unitMaxStates?.[unitId]?.crewRole,
  );
  const [error, setError] = useState<string | null>(null);
  const unit = units.find((entry) => entry.unitId === unitId);
  if (!unit) return null;

  const seated = pilots.find((pilot) => pilot.pilotId === unit.pilotId);
  const isDestroyed = (id: string) => getUnitReadiness(id) === 'Destroyed';
  const reserves = pilots.filter(
    (pilot) =>
      isRosterPilotDeployable(pilot) &&
      canTakeSeat({ units, pilots }, pilot.pilotId, isDestroyed),
  );
  const free = reserves.filter((pilot) => hasCrewTrade(pilot, trade));
  const otherTrades = otherTradesNote(reserves, unit.unitName, trade);
  const wreckOf = (pilotId: string) =>
    units.find((entry) => entry.pilotId === pilotId)?.unitName;

  // One wrapper for both states, so the test id stays on the same element.
  return (
    <div className="mb-4" data-testid="unit-pilot-picker">
      {seated ? (
        <Notice tone="success">
          {seated.pilotName} is assigned to {unit.unitName}.
        </Notice>
      ) : (
        <CampaignPanel title={`Assign a Pilot to ${unit.unitName}`}>
          <div className="space-y-2">
            {free.length === 0 ? (
              <p className="text-text-theme-secondary text-sm">
                No fit pilot is free. Select a pilot below and unassign them
                from their unit first.
              </p>
            ) : (
              <ul className="space-y-2">
                {free.map((pilot) => (
                  <CampaignRow
                    key={pilot.pilotId}
                    title={pilot.pilotName}
                    facts={
                      wreckOf(pilot.pilotId) && (
                        <CampaignFact icon="mech" word="Unit">
                          {wreckOf(pilot.pilotId)} Destroyed
                        </CampaignFact>
                      )
                    }
                    actions={
                      <Button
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
                    }
                  />
                ))}
              </ul>
            )}
            {otherTrades && (
              <p className="text-text-theme-secondary text-sm">{otherTrades}</p>
            )}
            <Notice>{error}</Notice>
          </div>
        </CampaignPanel>
      )}
    </div>
  );
}
