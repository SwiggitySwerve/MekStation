/**
 * Where "Assign Pilot" on a blocked unit leads: pick a free pilot for it. A
 * unit with more seats lists its crew, the driver first, takes further people
 * in or out and lets them swap seats.
 */
import Link from 'next/link';
import React, { useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, buttonClasses, Notice } from '@/components/ui';
import { useVaultPilots } from '@/lib/campaign/hooks/useVaultPilots';
import {
  hasCrewTrade,
  otherTradesNote,
  tradeWords,
} from '@/lib/campaign/personnel/crewTrade';
import {
  seatsKnown,
  subscribeSeats,
} from '@/lib/campaign/personnel/knownSeats';
import { canTakeSeat, crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { skillsInTrade } from '@/lib/campaign/personnel/tradeSkills';
import {
  crewSeats,
  emptySeatNote,
  emptySeats,
  seatCount,
  seatName,
  seatSwap,
  seatTrade,
} from '@/lib/campaign/personnel/vehicleCrew';
import {
  assignCampaignPilot,
  reseatCampaignCrew,
  unassignCampaignPilot,
} from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { combatSkillsLine } from './combatSkills';

const GroupHeading = ({ children }: { readonly children: string }) => (
  <p className="text-text-theme-primary pt-1 text-sm font-semibold">
    {children}
  </p>
);

export function UnitPilotPicker({
  unitId,
  badgeOf,
}: {
  readonly unitId: string;
  /** What to know about somebody before choosing them, like fatigue. */
  readonly badgeOf?: (pilot: ICampaignRosterEntry) => React.ReactNode;
}): React.ReactElement | null {
  const { units, pilots, getUnitReadiness } = useCampaignRosterStore();
  const limits = useStore(
    useCampaignStore(),
    (state) => state.campaign?.unitMaxStates?.[unitId],
  );
  const campaignId = useStore(
    useCampaignStore(),
    (state) => state.campaign?.id,
  );
  const options = useStore(
    useCampaignStore(),
    (state) => state.campaign?.options,
  );
  const vault = useVaultPilots();
  // Older 'Mechs and small craft show their seats once the load has read their designs.
  useSyncExternalStore(subscribeSeats, seatsKnown, seatsKnown);
  const [error, setError] = useState<string | null>(null);
  const unit = units.find((entry) => entry.unitId === unitId);
  if (!unit) return null;
  const trade = seatTrade(unit, limits, pilots);

  const skillsHere = (pilot: ICampaignRosterEntry) => {
    const record =
      vault.get(pilot.pilotId)?.skills ?? pilot.statblockData ?? undefined;
    return record && options
      ? skillsInTrade(pilot, trade, record, options)
      : (record ?? {});
  };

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
          actions={
            <Link
              prefetch={false}
              href={`/gameplay/campaigns/${encodeURIComponent(campaignId ?? '')}/personnel`}
              className={buttonClasses('ghost')}
            >
              Done
            </Link>
          }
        >
          <div className="space-y-2">
            {seats > 1 && (
              <>
                <p className="text-text-theme-secondary text-sm">
                  {seatCount(unit, limits)}
                </p>
                {crew.length > 0 && <GroupHeading>Aboard</GroupHeading>}
                <ul className="space-y-2" data-testid="unit-crew">
                  {crew.map((member, place) => {
                    const swap = seatSwap(unit, limits, place);
                    return (
                      <CampaignRow
                        key={member.pilotId}
                        inline
                        title={member.pilotName}
                        facts={
                          <>
                            <span>{seatName(limits, place, crew)}</span>
                            {badgeOf?.(member)}
                          </>
                        }
                        actions={
                          <>
                            {swap && (
                              <Button
                                variant="secondary"
                                aria-label={`Swap ${member.pilotName} to ${swap.seat}`}
                                onClick={() =>
                                  setError(
                                    reseatCampaignCrew(unitId, swap.crew)
                                      .reason ?? null,
                                  )
                                }
                              >
                                Swap to {swap.seat}
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              aria-label={`Unassign ${member.pilotName}`}
                              onClick={() =>
                                setError(
                                  unassignCampaignPilot(member.pilotId)
                                    .reason ?? null,
                                )
                              }
                            >
                              Unassign
                            </Button>
                          </>
                        }
                      />
                    );
                  })}
                  {emptySeats(limits, crew).map((seat) => (
                    <CampaignRow
                      key={seat}
                      inline
                      title={seat}
                      facts={<span>{emptySeatNote(limits)}</span>}
                    />
                  ))}
                </ul>
                {crew.length < seats && (
                  <GroupHeading>Free to Join</GroupHeading>
                )}
              </>
            )}
            {crew.length >= seats ? null : free.length === 0 ? (
              <p className="text-text-theme-secondary text-sm">
                {seats > 1
                  ? `No other ${trade ? tradeWords(trade) : 'person'} is free. Hire one, or unassign one from another unit.`
                  : 'No fit pilot is free. Select a pilot below and unassign them from their unit first.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {free.map((pilot) => (
                  <CampaignRow
                    key={pilot.pilotId}
                    inline
                    title={pilot.pilotName}
                    facts={
                      <>
                        <span>{combatSkillsLine(skillsHere(pilot))}</span>
                        {wreckOf(pilot.pilotId) && (
                          <CampaignFact icon="mech" word="Unit">
                            {wreckOf(pilot.pilotId)} Destroyed
                          </CampaignFact>
                        )}
                      </>
                    }
                    actions={
                      <>
                        {badgeOf?.(pilot)}
                        <Button
                          aria-label={`Assign ${pilot.pilotName}`}
                          onClick={() =>
                            setError(
                              assignCampaignPilot(unitId, pilot.pilotId)
                                .reason ?? null,
                            )
                          }
                          data-testid={`assign-pilot-${pilot.pilotId}`}
                        >
                          Assign
                        </Button>
                      </>
                    }
                  />
                ))}
              </ul>
            )}
            {otherTrades && (seats === 1 || free.length > 0) && (
              <p className="text-text-theme-secondary text-sm">{otherTrades}</p>
            )}
            <Notice>{error}</Notice>
          </div>
        </CampaignPanel>
      )}
    </div>
  );
}
