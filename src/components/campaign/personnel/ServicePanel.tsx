/** One person's service record in this campaign, and their rank. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  holdsCommand,
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import { secondJobsFor } from '@/lib/campaign/personnel/supportSkills';
import { staffTraining } from '@/lib/campaign/progression/serviceExperience';
import { getNumShares } from '@/lib/campaign/ranks/rankPay';
import {
  getRankNameByIndex,
  getTimeInRank,
  isOfficer,
  isOfficerByIndex,
  namedRankIndexes,
} from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { serviceContractEnd } from '@/lib/campaign/turnover/modifiers';
import { monthlySalary } from '@/lib/finances/salaryService';
import {
  chooseSecondJob,
  nameCommander,
  removeCommander,
  trainStaff,
} from '@/stores/campaign/campaignPersonnelActions';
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
  const offered = secondJobsFor(entry);
  // A second job held from an older version stays listed.
  const secondJobs =
    !entry.secondaryRole || offered.includes(entry.secondaryRole)
      ? offered
      : [entry.secondaryRole, ...offered];
  const serving = isRosterPilotSalaryEligible(entry);
  const contractEnd = serviceContractEnd(entry);
  const commander = holdsCommand(entry);
  const training =
    pilot || !serving ? undefined : staffTraining(entry, campaign.options);

  return (
    <div className="space-y-3 p-4 text-sm" data-testid="service-panel">
      <label className="text-text-theme-primary flex items-center gap-2 font-medium">
        Rank
        <select
          className="border-border-theme bg-surface-raised rounded-md border py-1 pr-10 pl-2"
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
      <label className="text-text-theme-primary flex items-center gap-2 font-medium">
        Second Job
        <select
          className="border-border-theme bg-surface-raised rounded-md border py-1 pr-10 pl-2"
          value={entry.secondaryRole ?? ''}
          disabled={guest || !serving}
          onChange={(event) =>
            setError(
              chooseSecondJob(
                pilotId,
                offered.find((job) => job === event.target.value),
              ).reason ?? null,
            )
          }
        >
          <option value="">None</option>
          {secondJobs.map((job) => (
            <option key={job} value={job}>
              {job}
            </option>
          ))}
        </select>
      </label>
      {guest && (
        <p className="text-text-theme-secondary">
          Only the host can change ranks, jobs and the commander.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-400">
          {error}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <Row label="Officer">{isOfficer(entry, rankSystem) ? 'Yes' : 'No'}</Row>
        <Row label="Commander">{commander ? 'Yes' : 'No'}</Row>
        <Row label="Time in Rank">
          <span data-testid="time-in-rank">
            {getTimeInRank(entry, campaign.currentDate.toISOString()).display}
          </span>
        </Row>
        <Row label="Date Hired">
          {formatCampaignDate(new Date(entry.hireDate))}
        </Row>
        {contractEnd && campaign.options.useTurnover && (
          <Row label="Service Contract">
            {contractEnd > campaign.currentDate ? 'Until' : 'Ended'}{' '}
            {formatCampaignDate(contractEnd)}
          </Row>
        )}
        {entry.loyalty !== undefined && (
          <Row label="Loyalty">{entry.loyalty}</Row>
        )}
        {serving && (
          <Row label="Monthly Salary">
            {monthlySalary(entry, pilot, campaign.options).format()}
          </Row>
        )}
        <Row label="Role">{entry.primaryRole}</Row>
        {isSupportRole(entry.primaryRole) && (
          <Row label="Experience">
            {entry.experienceLevel
              ? levelLabel(entry.experienceLevel)
              : 'Not recorded'}
          </Row>
        )}
        {isSupportRole(entry.primaryRole) && (
          <Row label="Experience Points">{entry.xp}</Row>
        )}
        {campaign.options.useShareSystem && (
          <Row label="Profit Shares">
            {getNumShares(entry, pilot, rankSystem)}
          </Row>
        )}
      </dl>
      {!guest && (commander || isRosterPilotDeployable(entry)) && (
        <button
          type="button"
          className="border-border-theme bg-surface-raised text-text-theme-primary mr-2 rounded-md border px-3 py-1.5 font-medium"
          onClick={() =>
            setError(
              (commander ? removeCommander : nameCommander)(pilotId).reason ??
                null,
            )
          }
        >
          {commander ? 'Remove Commander' : 'Name Commander'}
        </button>
      )}
      {training && !guest && (
        <button
          type="button"
          className="border-border-theme bg-surface-raised text-text-theme-primary rounded-md border px-3 py-1.5 font-medium disabled:opacity-50"
          disabled={entry.xp < training.cost}
          onClick={() => setError(trainStaff(pilotId).reason ?? null)}
        >
          Train to {levelLabel(training.level)} ({training.cost} XP)
        </button>
      )}
    </div>
  );
}

const levelLabel = (level: MarketExperienceLevel) =>
  level[0].toUpperCase() + level.slice(1);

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
