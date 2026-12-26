/**
 * The side panel's Assignment tab: the pilot's unit in this campaign, or the
 * campaign's units that have no pilot, or a free seat for a further person, and
 * need their trade. The survivor of a destroyed unit sees both.
 * Reads and writes the campaign roster, which is what readiness and launch
 * check.
 */

import Link from 'next/link';
import React, { useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';

import { CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Button, buttonClasses, Notice } from '@/components/ui';
import {
  hasCrewTrade,
  otherUnitsNote,
} from '@/lib/campaign/personnel/crewTrade';
import {
  seatsKnown,
  subscribeSeats,
} from '@/lib/campaign/personnel/knownSeats';
import { crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  crewSeats,
  seatCount,
  seatTrade,
} from '@/lib/campaign/personnel/vehicleCrew';
import { pilotAssignmentHref } from '@/lib/campaign/readiness/selectUnitReadiness';
import {
  assignCampaignPilot,
  unassignCampaignPilot,
} from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

interface CrewAssignmentPanelProps {
  /** Roster pilot id to render assignment controls for */
  readonly pilotId: string;
}

export function CrewAssignmentPanel({
  pilotId,
}: CrewAssignmentPanelProps): React.ReactElement {
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const getUnitReadiness = useCampaignRosterStore(
    (state) => state.getUnitReadiness,
  );
  const limits = useStore(
    useCampaignStore(),
    (state) => state.campaign?.unitMaxStates,
  );
  const campaignId = useStore(
    useCampaignStore(),
    (state) => state.campaign?.id,
  );
  // Older 'Mechs and small craft show their seats once the load has read their designs.
  useSyncExternalStore(subscribeSeats, seatsKnown, seatsKnown);
  const [error, setError] = useState<string | null>(null);

  const pilot = pilots.find((entry) => entry.pilotId === pilotId);
  const current = units.find((unit) => crewOf(unit).includes(pilotId));
  const currentSeats = current && seatCount(current, limits?.[current.unitId]);
  const crewHref =
    currentSeats && campaignId
      ? pilotAssignmentHref(
          `/gameplay/campaigns/${encodeURIComponent(campaignId)}`,
          current.unitId,
        )
      : undefined;
  const survivor =
    current !== undefined &&
    pilot !== undefined &&
    isRosterPilotDeployable(pilot) &&
    getUnitReadiness(current.unitId) === 'Destroyed';
  const empty = units
    .filter(
      (unit) =>
        unit !== current &&
        (!unit.pilotId ||
          crewOf(unit).length < crewSeats(limits?.[unit.unitId])) &&
        getUnitReadiness(unit.unitId) !== 'Destroyed',
    )
    .map((unit) => ({
      ...unit,
      trade: seatTrade(unit, limits?.[unit.unitId], pilots),
      seats: seatCount(unit, limits?.[unit.unitId]),
    }));
  // Some of them have a pilot already and room for more.
  const crewed = empty.some((unit) => unit.pilotId);
  const fitting = empty.filter(
    (unit) => !pilot || hasCrewTrade(pilot, unit.trade),
  );
  const otherUnits = pilot ? otherUnitsNote(pilot, empty) : null;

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
          {currentSeats && (
            <p className="text-text-theme-secondary text-sm">{currentSeats}</p>
          )}
          <HostOnly to="assign pilots">
            <Button
              variant="secondary"
              onClick={() =>
                setError(unassignCampaignPilot(pilotId).reason ?? null)
              }
              data-testid="unassign-button"
            >
              Unassign
            </Button>
            {crewHref && (
              <Link
                prefetch={false}
                href={crewHref}
                className={`${buttonClasses('primary')} ml-2`}
              >
                Manage Crew
              </Link>
            )}
          </HostOnly>
        </div>
      ) : (
        <>
          <p className="text-text-theme-secondary text-sm">Unassigned</p>
          <HostOnly to="assign pilots" />
        </>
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
            {crewed ? 'Units With a Free Seat' : 'Units Without a Pilot'}
          </h3>
          {empty.length === 0 && (
            <p className="text-text-theme-secondary text-sm">
              {survivor
                ? 'No working unit is without a pilot.'
                : 'Every unit in this campaign has a pilot.'}
            </p>
          )}
          {fitting.length > 0 && (
            <ul className="space-y-2" data-testid="available-slots">
              {fitting.map((unit) => (
                <CampaignRow
                  key={unit.unitId}
                  level={4}
                  title={unit.unitName}
                  facts={unit.seats && <span>{unit.seats}</span>}
                  actions={
                    <HostOnly>
                      <Button
                        variant="primary"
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
                    </HostOnly>
                  }
                />
              ))}
            </ul>
          )}
          {otherUnits && (
            <p className="text-text-theme-secondary text-sm">{otherUnits}</p>
          )}
        </div>
      )}

      <Notice data-testid="assignment-error">{error}</Notice>
    </div>
  );
}
