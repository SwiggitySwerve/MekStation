import { useMemo } from 'react';

import { AwardGrid, AwardProgress } from '@/components/award';
import { PilotAbilitiesPanel } from '@/components/pilots/PilotAbilitiesPanel';
import { PilotProgressionPanel } from '@/components/pilots/PilotProgressionPanel';
import { SPAList, type ISPAListEntry } from '@/components/spa';
import { Card, CardSection, Notice, StatRow, StatList } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import { PILOT_STATUS_WORDS } from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { IPilot, PilotStatus, PilotType } from '@/types/pilot';

import { CombatSkills } from './CombatSkills';

export interface PilotOverviewTabProps {
  pilot: IPilot;
  pilotId: string;
  /** True right after the pilot was created (`?creating=1`). */
  isCreationFlow?: boolean;
}

interface CareerStats {
  readonly missionsCompleted: number;
  readonly victories: number;
  readonly defeats: number;
  readonly draws: number;
  readonly totalKills: number;
  readonly winRate: number;
}

function WoundsCard({
  wounds,
}: {
  readonly wounds: number;
}): React.ReactElement | null {
  if (wounds <= 0) return null;

  return (
    <Card variant="dark" className="border-red-600/30 bg-red-900/10">
      <CardSection title="Wounds" />
      <div className="flex items-center gap-3">
        <div className="flex gap-1">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                i < wounds
                  ? 'border-red-500 bg-red-600'
                  : 'border-border-theme-subtle bg-surface-raised/30'
              }`}
            >
              {i < wounds && (
                <AppIcon name="close" size="inline" className="text-white" />
              )}
            </div>
          ))}
        </div>
        <span className="font-medium text-red-400">{wounds}/6 wounds</span>
      </div>
      <p className="text-text-theme-secondary mt-3 text-xs">
        Skill penalty: +{wounds} to all skill checks
      </p>
    </Card>
  );
}

function CareerStatsCard({
  careerStats,
}: {
  readonly careerStats: CareerStats | null;
}): React.ReactElement | null {
  if (!careerStats) return null;

  return (
    <Card variant="dark">
      <CardSection title="Career Statistics" />
      <StatList>
        <StatRow label="Missions" value={careerStats.missionsCompleted} />
        <StatRow label="Victories" value={careerStats.victories} />
        <StatRow label="Defeats" value={careerStats.defeats} />
        <StatRow label="Draws" value={careerStats.draws} />
        <StatRow label="Win Rate" value={`${careerStats.winRate}%`} />
        <StatRow label="Total Kills" value={careerStats.totalKills} />
      </StatList>
    </Card>
  );
}

function SpecialAbilitiesCard({
  spaEntries,
}: {
  readonly spaEntries: readonly ISPAListEntry[];
}): React.ReactElement | null {
  if (spaEntries.length === 0) return null;

  return (
    <Card variant="dark">
      <CardSection title="Special Abilities" />
      <div className="mt-3">
        <SPAList
          abilities={spaEntries}
          variant="expanded"
          withTooltip
          ariaLabel="Pilot special abilities (read-only summary)"
        />
      </div>
    </Card>
  );
}

const UNAVAILABLE_STATUS: Partial<Record<PilotStatus, string>> = {
  [PilotStatus.MIA]: PILOT_STATUS_WORDS[CampaignPilotStatus.MIA],
  [PilotStatus.KIA]: PILOT_STATUS_WORDS[CampaignPilotStatus.KIA],
  [PilotStatus.Retired]: PILOT_STATUS_WORDS[CampaignPilotStatus.Retired],
};

export function PilotOverviewTab({
  pilot,
  pilotId,
  isCreationFlow = false,
}: PilotOverviewTabProps): React.ReactElement {
  const isPersistent = pilot.type === PilotType.Persistent;
  const isActive =
    pilot.status === PilotStatus.Active || pilot.status === PilotStatus.Injured;

  // One career record: the vault's battle records, folded by
  // derivePilotStats, the same numbers award progress shows.
  const careerStats = useMemo(() => {
    if (!isPersistent) return null;
    const { career, combat } = derivePilotStats(pilot.battleRecords);
    const { missionsCompleted, victories, defeats, draws } = career;
    const winRate =
      missionsCompleted > 0
        ? Math.round((victories / missionsCompleted) * 100)
        : 0;
    return {
      missionsCompleted,
      victories,
      defeats,
      draws,
      totalKills: combat.totalKills,
      winRate,
    };
  }, [isPersistent, pilot.battleRecords]);

  // What a pilot who cannot advance owns, read only. A pilot who can has
  // the abilities editor.
  const spaEntries: readonly ISPAListEntry[] = useMemo(
    () =>
      (pilot.abilities ?? []).map((ref) => ({
        abilityId: ref.abilityId,
        designation: ref.designation,
        xpSpent: ref.xpSpent,
      })),
    [pilot.abilities],
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <WoundsCard wounds={pilot.wounds} />
        {isPersistent && isActive ? (
          <>
            <PilotProgressionPanel pilot={pilot} />
            <PilotAbilitiesPanel
              pilot={pilot}
              isCreationFlow={isCreationFlow}
              embedded
            />
          </>
        ) : (
          <>
            <Notice tone="info" title="Progression Unavailable">
              {isPersistent
                ? `This pilot is ${UNAVAILABLE_STATUS[pilot.status]} and cannot advance skills or abilities.`
                : 'Statblock pilots do not track progression. They are intended for quick NPC creation.'}
            </Notice>
            <CombatSkills skills={pilot.skills} />
            <SpecialAbilitiesCard spaEntries={spaEntries} />
          </>
        )}
      </div>

      <div className="space-y-6">
        <CareerStatsCard careerStats={careerStats} />
        {isPersistent && <AwardGrid pilotId={pilotId} />}
        {isPersistent && <AwardProgress pilotId={pilotId} />}
      </div>
    </div>
  );
}
