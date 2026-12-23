/** One person's service record in this campaign, and their rank. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { getNumShares } from '@/lib/campaign/ranks/rankPay';
import {
  getRankNameByIndex,
  getTimeInRank,
  isOfficer,
  isOfficerByIndex,
  namedRankIndexes,
} from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { changeRank } from '@/stores/campaign/campaignRankActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotById } from '@/stores/usePilotStore';
import { isSupportRole } from '@/types/campaign/enums/CampaignPersonnelRole';

interface ServicePanelProps {
  /** Roster pilot id */
  readonly pilotId: string;
}

export function ServicePanel({
  pilotId,
}: ServicePanelProps): React.ReactElement | null {
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const pilot = usePilotById(pilotId);
  const [error, setError] = useState<string | null>(null);
  if (!entry || !campaign) return null;

  const rankSystem = campaignRankSystem(campaign.options.rankSystemCode);
  const guest = campaign.coopSession?.mode === 'guest';
  const named = namedRankIndexes(entry.primaryRole, rankSystem);
  // A rank held from another rank system or job stays listed.
  const indexes = named.includes(entry.rankIndex)
    ? named
    : [...named, entry.rankIndex].sort((a, b) => a - b);

  return (
    <div className="space-y-3 p-4 text-sm" data-testid="service-panel">
      <label className="text-text-theme-primary flex items-center gap-2 font-medium">
        Rank
        <select
          className="border-border-theme bg-surface-raised rounded-md border px-2 py-1"
          value={entry.rankIndex}
          disabled={guest}
          onChange={(event) =>
            setError(
              changeRank(pilotId, Number(event.target.value)).reason ?? null,
            )
          }
        >
          {indexes.map((index) => (
            <option key={index} value={index}>
              {getRankNameByIndex(index, entry.primaryRole, rankSystem)}
              {isOfficerByIndex(index, rankSystem) ? ' (Officer)' : ''}
            </option>
          ))}
        </select>
      </label>
      {guest && (
        <p className="text-text-theme-secondary">
          Only the host can change ranks.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-400">
          {error}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <Row label="Officer">{isOfficer(entry, rankSystem) ? 'Yes' : 'No'}</Row>
        <Row label="Time in Rank">
          <span data-testid="time-in-rank">
            {getTimeInRank(entry, campaign.currentDate.toISOString()).display}
          </span>
        </Row>
        <Row label="Date Hired">
          {formatCampaignDate(new Date(entry.hireDate))}
        </Row>
        <Row label="Role">{entry.primaryRole}</Row>
        {isSupportRole(entry.primaryRole) && (
          <Row label="Experience">{experienceLabel(entry)}</Row>
        )}
        {campaign.options.useShareSystem && (
          <Row label="Profit Shares">
            {getNumShares(entry, pilot, rankSystem)}
          </Row>
        )}
      </dl>
    </div>
  );
}

/** The level they were hired at, capitalised. */
function experienceLabel({ experienceLevel }: ICampaignRosterEntry): string {
  if (!experienceLevel) return 'Not recorded';
  return experienceLevel[0].toUpperCase() + experienceLevel.slice(1);
}

function Row({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      <dt className="text-text-theme-secondary">{label}</dt>
      <dd className="text-text-theme-primary">{children}</dd>
    </>
  );
}
