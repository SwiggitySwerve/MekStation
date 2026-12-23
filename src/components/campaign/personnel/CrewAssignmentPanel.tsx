/**
 * The side panel's Assignment tab: the pilot's unit in this campaign, or the
 * campaign's units that have no pilot. The survivor of a destroyed unit sees both.
 * Reads and writes the campaign roster, which is what readiness and launch
 * check.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  assignCampaignPilot,
  unassignCampaignPilot,
} from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

interface CrewAssignmentPanelProps {
  /** Roster pilot id to render assignment controls for */
  readonly pilotId: string;
}

export function CrewAssignmentPanel({
  pilotId,
}: CrewAssignmentPanelProps): React.ReactElement {
  const units = useCampaignRosterStore((state) => state.units);
  const getUnitReadiness = useCampaignRosterStore(
    (state) => state.getUnitReadiness,
  );
  const [error, setError] = useState<string | null>(null);

  const pilot = useCampaignRosterStore((state) =>
    state.pilots.find((entry) => entry.pilotId === pilotId),
  );
  const current = units.find((unit) => unit.pilotId === pilotId);
  const survivor =
    current !== undefined &&
    pilot !== undefined &&
    isRosterPilotDeployable(pilot) &&
    getUnitReadiness(current.unitId) === 'Destroyed';
  const empty = units.filter(
    (unit) => !unit.pilotId && getUnitReadiness(unit.unitId) !== 'Destroyed',
  );

  return (
    <div className="space-y-4 p-4" data-testid="crew-assignment-panel">
      {current ? (
        <div className="space-y-2">
          <p className="text-text-theme-primary text-sm font-medium">
            Currently assigned:{' '}
            <span data-testid="current-assignment-unit">
              {current.unitName}
            </span>
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setError(unassignCampaignPilot(pilotId).reason ?? null)
            }
            data-testid="unassign-button"
          >
            Unassign
          </Button>
        </div>
      ) : (
        <p className="text-text-theme-secondary text-sm">Unassigned</p>
      )}
      {survivor && (
        <p className="text-text-theme-secondary text-sm">
          {current.unitName} is destroyed. {pilot.pilotName} can take over
          another unit.
        </p>
      )}
      {(!current || survivor) && (
        <div className="space-y-2">
          <h3 className="text-text-theme-primary text-sm font-semibold">
            Units Without a Pilot
          </h3>
          {empty.length === 0 ? (
            <p className="text-text-theme-secondary text-sm">
              {survivor
                ? 'No working unit is without a pilot.'
                : 'Every unit in this campaign has a pilot.'}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="available-slots">
              {empty.map((unit) => (
                <li
                  key={unit.unitId}
                  className="border-border-theme-subtle flex items-center justify-between rounded border p-2"
                >
                  <span className="text-text-theme-secondary text-sm">
                    {unit.unitName}
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    aria-label={`Assign to ${unit.unitName}`}
                    onClick={() =>
                      setError(
                        assignCampaignPilot(unit.unitId, pilotId).reason ??
                          null,
                      )
                    }
                    data-testid={`assign-button-${unit.unitId}`}
                  >
                    Assign
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p
          className="rounded border border-red-600/30 bg-red-900/20 p-2 text-sm text-red-400"
          role="alert"
          data-testid="assignment-error"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export default CrewAssignmentPanel;
