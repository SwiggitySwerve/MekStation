import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import {
  designationFor,
  PilotStatusBadge,
  UnitEndBadges,
} from '@/components/gameplay/post-battle/battleEndBadges';
import { useReviewedCrews } from '@/components/gameplay/post-battle/useReviewedCrews';
import { seatState } from '@/lib/campaign/personnel/vehicleCrew';
import {
  reviewedPilotNames,
  reviewedUnitNames,
} from '@/lib/campaign/processors/crewResults';
import { withDriversRolled } from '@/lib/campaign/processors/vehicleCrewFate';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import {
  BATTLE_RESULT_LABEL,
  battleResultForSide,
} from '@/types/gameplay/BattleResult';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { useOwnBattleUnits } from './useOwnBattleUnits';

/**
 * How a co-op mission's last counted battle ended, and in what state each unit
 * of the company and its crew came back, the reader's own first. Every member reads it here: a guest
 * has no review page, and after a settled battle has seen nothing of it. The
 * campaign keeps results for 31 days (`appliedOutcomes`); older ones draw nothing.
 */
export function LastBattleResult({
  campaign,
  missionId,
}: {
  readonly campaign: ICampaign & {
    readonly recentlyAppliedOutcomes?: readonly IAppliedCombatOutcome[];
  };
  readonly missionId: string;
}): React.ReactElement | null {
  const last = (campaign.recentlyAppliedOutcomes ?? [])
    .filter(({ contractId }) => contractId === missionId)
    .at(-1);
  return last ? <Result campaign={campaign} counted={last} /> : null;
}

function Result({
  campaign,
  counted,
}: {
  readonly campaign: ICampaign;
  readonly counted: IAppliedCombatOutcome;
}): React.ReactElement {
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const crews = useReviewedCrews(counted) ?? {};
  const outcome = withDriversRolled(campaign, counted);
  const unitNames = reviewedUnitNames(campaign, outcome, units);
  const pilotNames = reviewedPilotNames(outcome, pilots);
  const { winner, turnCount } = outcome.report;
  const own = useOwnBattleUnits(
    getCoopMatchId(campaign.coopSession),
    counted.matchId,
  );
  const company = outcome.unitDeltas.filter(
    ({ side, playedBy }) => side === GameSide.Player && !playedBy,
  );
  const mine = company.filter(({ unitId }) => own.has(unitId));
  const others = company.filter(({ unitId }) => !own.has(unitId));
  // One heading over everything would say nothing.
  const split = mine.length > 0 && others.length > 0;
  return (
    <section
      className="border-border-theme mb-3 rounded-lg border p-3"
      data-testid={`last-battle-${outcome.contractId}`}
    >
      <h4 className="text-text-theme-primary text-sm font-semibold">
        Last Battle:{' '}
        {BATTLE_RESULT_LABEL[battleResultForSide(winner, GameSide.Player)]} in
        Turn {turnCount}
      </h4>
      {[
        { heading: 'Your Units', deltas: mine },
        { heading: 'Other Units', deltas: others },
      ]
        .filter(({ deltas }) => deltas.length > 0)
        .map(({ heading, deltas }) => (
          <React.Fragment key={heading}>
            {split && (
              <h5 className="text-text-theme-secondary mt-3 text-xs font-semibold">
                {heading}
              </h5>
            )}
            <ul className="mt-2 space-y-2">
              {deltas.map((delta) => {
                const { unitId } = delta;
                const people = [
                  {
                    name: pilotNames[unitId] ?? 'Pilot',
                    state: seatState(delta.pilotState, 0),
                  },
                  ...(crews[unitId]?.others ?? []),
                ];
                return (
                  <li key={unitId} className="text-[13px]">
                    <p className="text-text-theme-primary flex items-center justify-between gap-2 font-medium">
                      <span className="min-w-0 break-words">
                        {unitNames[unitId] ??
                          designationFor(outcome.report, unitId)}
                      </span>
                      <span className="flex shrink-0 gap-2">
                        <UnitEndBadges outcome={outcome} delta={delta} />
                      </span>
                    </p>
                    {people.map(({ name, state }, seat) => (
                      <p
                        key={seat}
                        className="text-text-theme-secondary mt-1 flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0 break-words">{name}</span>
                        <PilotStatusBadge status={state.finalStatus} />
                      </p>
                    ))}
                  </li>
                );
              })}
            </ul>
          </React.Fragment>
        ))}
    </section>
  );
}
