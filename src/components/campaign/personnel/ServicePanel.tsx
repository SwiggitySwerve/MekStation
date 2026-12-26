/** One person's service record in this campaign, and their rank. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { Button, Notice, Select, StatList, StatRow } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { fatigueOptions } from '@/lib/campaign/fatigue/fatigue';
import {
  holdsCommand,
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import { secondJobsFor } from '@/lib/campaign/personnel/supportSkills';
import { toughnessScore } from '@/lib/campaign/personnel/toughness';
import { staffTraining } from '@/lib/campaign/progression/serviceExperience';
import { SKILL_PRICE_RULE } from '@/lib/campaign/progression/skillCostTraits';
import { getNumShares } from '@/lib/campaign/ranks/rankPay';
import {
  getRankNameByIndex,
  getTimeInRank,
  getTimeInService,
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
  setLeave,
  trainStaff,
} from '@/stores/campaign/campaignPersonnelActions';
import { changeRank } from '@/stores/campaign/campaignRankActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotById } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { isSupportRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { CommandSkills } from './CommandSkills';
import { LearnTrade } from './LearnTrade';
import { TradeSkills } from './TradeSkills';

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

  const toughness = toughnessScore(campaign, pilotId);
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
  const mayCommand = commander || isRosterPilotDeployable(entry);
  const onLeave = entry.status === CampaignPilotStatus.OnLeave;
  // Leave can always be ended, also once fatigue has been turned off.
  const mayTakeLeave =
    fatigueOptions(campaign).useFatigue && isRosterPilotDeployable(entry);
  const training =
    pilot || !serving ? undefined : staffTraining(entry, campaign.options);

  return (
    <div className="space-y-5 p-4 text-sm" data-testid="service-panel">
      <Notice>{error}</Notice>
      <Group title="Duty">
        <StatList className="space-y-1">
          {onLeave && <StatRow mono={false} label="Status" value="On Leave" />}
          <StatRow
            mono={false}
            label="Commander"
            value={commander ? 'Yes' : 'No'}
          />
        </StatList>
        {!guest && (mayCommand || onLeave || mayTakeLeave) && (
          <div className="flex flex-wrap gap-2">
            {mayCommand && (
              <Button
                onClick={() =>
                  setError(
                    (commander ? removeCommander : nameCommander)(pilotId)
                      .reason ?? null,
                  )
                }
              >
                {commander ? 'Remove Commander' : 'Name Commander'}
              </Button>
            )}
            {(onLeave || mayTakeLeave) && (
              <Button
                onClick={() =>
                  setError(setLeave(pilotId, !onLeave).reason ?? null)
                }
              >
                {onLeave ? 'Recall from Leave' : 'Send on Leave'}
              </Button>
            )}
          </div>
        )}
        {guest && (
          <p className="text-text-theme-secondary">
            Only the host can change ranks, jobs, leave and the commander.
          </p>
        )}
      </Group>
      <Group title="Rank and Jobs">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            variant="compact"
            label="Rank"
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
          </Select>
          <Select
            variant="compact"
            label="Second Job"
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
          </Select>
        </div>
        {pilot && (
          <TradeSkills
            key={`skills-${pilotId}`}
            entry={entry}
            pilot={pilot}
            options={campaign.options}
            mayTrain={!guest && serving}
          />
        )}
        <StatList className="space-y-1">
          <StatRow mono={false} label="Role" value={entry.primaryRole} />
          <StatRow
            mono={false}
            label="Officer"
            value={isOfficer(entry, rankSystem) ? 'Yes' : 'No'}
          />
          <StatRow
            mono={false}
            label="Time in Rank"
            value={
              <span data-testid="time-in-rank">
                {
                  getTimeInRank(entry, campaign.currentDate.toISOString())
                    .display
                }
              </span>
            }
          />
        </StatList>
        {pilot && !guest && serving && (
          <LearnTrade key={pilotId} entry={entry} pilot={pilot} />
        )}
      </Group>
      <Group title="Service and Pay">
        <StatList className="space-y-1">
          <StatRow
            mono={false}
            label="Date Hired"
            value={formatCampaignDate(new Date(entry.hireDate))}
          />
          {campaign.options.trackTimeInService && serving && (
            <StatRow
              mono={false}
              label="Time in Service"
              value={
                getTimeInService(entry, campaign.currentDate.toISOString())
                  .display
              }
            />
          )}
          {entry.isBondsman && (
            <StatRow mono={false} label="Bondsman" value="Yes" />
          )}
          {contractEnd && campaign.options.useTurnover && (
            <StatRow
              mono={false}
              label="Service Contract"
              value={`${contractEnd > campaign.currentDate ? 'Until' : 'Ended'} ${formatCampaignDate(contractEnd)}`}
            />
          )}
          {/* A guest through the home door has no seed to work the score out from. */}
          {campaign.options.useToughness && !guest && (
            <StatRow
              mono={false}
              label="Toughness"
              value={toughness > 0 ? `+${toughness}` : toughness}
            />
          )}
          {entry.loyalty !== undefined && (
            <StatRow mono={false} label="Loyalty" value={entry.loyalty} />
          )}
          {serving && (
            <StatRow
              mono={false}
              label="Monthly Salary"
              value={monthlySalary(entry, pilot, campaign.options).format()}
            />
          )}
          {campaign.options.useShareSystem && (
            <StatRow
              mono={false}
              label="Profit Shares"
              value={getNumShares(
                entry,
                pilot,
                rankSystem,
                campaign.options.sharesForAll ?? true,
              )}
            />
          )}
        </StatList>
      </Group>
      {isSupportRole(entry.primaryRole) && (
        <Group title="Training">
          <StatList className="space-y-1">
            <StatRow
              mono={false}
              label="Experience"
              value={
                entry.experienceLevel
                  ? levelLabel(entry.experienceLevel)
                  : 'Not recorded'
              }
            />
            <StatRow mono={false} label="Experience Points" value={entry.xp} />
          </StatList>
          {training && !guest && (
            <Button
              disabled={entry.xp < training.cost}
              aria-describedby={
                entry.xp < training.cost ? 'training-missing-xp' : undefined
              }
              onClick={() => setError(trainStaff(pilotId).reason ?? null)}
            >
              Train to {levelLabel(training.level)} ({training.cost} XP)
            </Button>
          )}
          {training && !guest && entry.xp < training.cost && (
            <p id="training-missing-xp" className="text-text-theme-secondary">
              Need {training.cost - entry.xp} more XP.
            </p>
          )}
          {training && (
            <p className="text-text-theme-secondary">{SKILL_PRICE_RULE}</p>
          )}
        </Group>
      )}
      {!pilot && <CommandSkills pilotId={pilotId} />}
    </div>
  );
}

function Group({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="space-y-2">
      <h3 className="text-text-theme-primary text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const levelLabel = (level: MarketExperienceLevel) =>
  level[0].toUpperCase() + level.slice(1);
