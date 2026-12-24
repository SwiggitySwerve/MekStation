/**
 * Where "Assign pilot" on a blocked unit leads: pick a free pilot for it. A
 * vehicle with more seats lists its crew, the driver first, and takes further
 * people in or out.
 */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, Notice } from '@/components/ui';
import {
  hasCrewTrade,
  otherTradesNote,
} from '@/lib/campaign/personnel/crewTrade';
import { canTakeSeat, crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { crewSeats, seatCount } from '@/lib/campaign/personnel/vehicleCrew';
import {
  assignCampaignPilot,
  unassignCampaignPilot,
} from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function UnitPilotPicker({
  unitId,
}: {
  readonly unitId: string;
}): React.ReactElement | null {
  const { units, pilots, getUnitReadiness } = useCampaignRosterStore();
  const limits = useStore(
    useCampaignStore(),
    (state) => state.campaign?.unitMaxStates?.[unitId],
  );
  const trade = limits?.crewRole;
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
    units.find((entry) => crewOf(entry).includes(pilotId))?.unitName;
  const seats = crewSeats(limits);
  const crew = crewOf(unit).flatMap(
    (id) => pilots.find((pilot) => pilot.pilotId === id) ?? [],
  );

  // One wrapper for both states, so the test id stays on the same element.
  return (
    <div className="mb-4" data-testid="unit-pilot-picker">
      {seated && seats === 1 ? (
        <Notice tone="success">
          {seated.pilotName} is assigned to {unit.unitName}.
        </Notice>
      ) : (
        <CampaignPanel
          title={
            seats > 1
              ? `Crew of ${unit.unitName}`
              : `Assign a Pilot to ${unit.unitName}`
          }
        >
          <div className="space-y-2">
            {seats > 1 && (
              <>
                <p className="text-text-theme-secondary text-sm">
                  {seatCount(unit, limits)}
                </p>
                <ul className="space-y-2" data-testid="unit-crew">
                  {crew.map((member) => (
                    <CampaignRow
                      key={member.pilotId}
                      title={member.pilotName}
                      facts={
                        member.pilotId === unit.pilotId && <span>Driver</span>
                      }
                      actions={
                        <Button
                          variant="secondary"
                          aria-label={`Take Out ${member.pilotName}`}
                          onClick={() =>
                            setError(
                              unassignCampaignPilot(member.pilotId).reason ??
                                null,
                            )
                          }
                        >
                          Take Out
                        </Button>
                      }
                    />
                  ))}
                </ul>
              </>
            )}
            {crew.length >= seats ? null : free.length === 0 ? (
              <p className="text-text-theme-secondary text-sm">
                {seats > 1
                  ? 'Nobody fit with this trade is free.'
                  : 'No fit pilot is free. Select a pilot below and unassign them from their unit first.'}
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
