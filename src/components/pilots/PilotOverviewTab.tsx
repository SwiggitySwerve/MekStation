import { useMemo } from 'react';

import { AwardGrid, AwardProgress } from '@/components/award';
import { PilotProgressionPanel } from '@/components/pilots/PilotProgressionPanel';
import { SPAList, type ISPAListEntry } from '@/components/spa';
import { Card, CardSection, Badge, StatRow, StatList } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import {
  IPilot,
  PilotStatus,
  PilotType,
  getPilotRating,
  getSkillLabel,
} from '@/types/pilot';

import { PilotStatusBadge } from './PilotStatusBadge';

export interface PilotOverviewTabProps {
  pilot: IPilot;
  pilotId: string;
  onUpdate: () => void;
}

interface CareerStats {
  readonly missionsCompleted: number;
  readonly victories: number;
  readonly defeats: number;
  readonly draws: number;
  readonly totalKills: number;
  readonly winRate: number;
}

function getSkillBadgeVariant(skill: number): 'emerald' | 'amber' | 'red' {
  if (skill <= 3) return 'emerald';
  return skill <= 5 ? 'amber' : 'red';
}

function IdentityCard({
  pilot,
  isPersistent,
}: {
  readonly pilot: IPilot;
  readonly isPersistent: boolean;
}): React.ReactElement {
  return (
    <Card variant="accent-left" accentColor="amber" className="p-5">
      <div className="flex items-start gap-4">
        <div className="bg-surface-raised border-border-theme-subtle flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-xl border">
          <SvgIcon
            size="feature"
            className="text-text-theme-secondary h-10 w-10"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
            />
          </SvgIcon>
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="text-text-theme-primary truncate text-xl font-bold">
            {pilot.name}
          </h2>
          {pilot.callsign && (
            <p className="text-accent font-medium">
              &quot;{pilot.callsign}&quot;
            </p>
          )}
          {pilot.affiliation && (
            <p className="text-text-theme-secondary mt-1 text-sm">
              {pilot.affiliation}
            </p>
          )}

          <div className="mt-3 flex items-center gap-2">
            <PilotStatusBadge status={pilot.status} />
            <Badge variant={isPersistent ? 'emerald' : 'amber'} size="sm">
              {isPersistent ? 'Persistent' : 'Statblock'}
            </Badge>
          </div>
        </div>
      </div>
    </Card>
  );
}

function SkillScore({
  label,
  value,
}: {
  readonly label: string;
  readonly value: number;
}): React.ReactElement {
  return (
    <div className="text-center">
      <div className="text-accent text-4xl font-bold tabular-nums">{value}</div>
      <div className="text-text-theme-secondary mt-1 text-xs">{label}</div>
      <Badge variant={getSkillBadgeVariant(value)} size="sm" className="mt-2">
        {getSkillLabel(value)}
      </Badge>
    </div>
  );
}

function SkillsCard({ pilot }: { readonly pilot: IPilot }): React.ReactElement {
  return (
    <Card variant="dark">
      <CardSection title="Combat Skills" />
      <div className="flex items-center justify-center gap-12 py-4">
        <SkillScore label="Gunnery" value={pilot.skills.gunnery} />
        <div className="text-border-theme text-5xl font-light">/</div>
        <SkillScore label="Piloting" value={pilot.skills.piloting} />
      </div>
      <div className="text-text-theme-secondary border-border-theme-subtle border-t pt-3 text-center text-sm">
        Pilot Rating:{' '}
        <span className="text-accent font-bold">
          {getPilotRating(pilot.skills)}
        </span>
      </div>
    </Card>
  );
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
                <SvgIcon
                  size="inline"
                  className="h-3 w-3 text-white"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path
                    fillRule="evenodd"
                    d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                    clipRule="evenodd"
                  />
                </SvgIcon>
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
          groupByCategory
          withTooltip
          ariaLabel="Pilot special abilities (read-only summary)"
        />
      </div>
    </Card>
  );
}

function ProgressionUnavailableCard({
  pilot,
  isPersistent,
}: {
  readonly pilot: IPilot;
  readonly isPersistent: boolean;
}): React.ReactElement {
  return (
    <Card variant="dark" className="p-8 text-center">
      <div className="bg-surface-raised/50 mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
        <SvgIcon
          size="feature"
          className="text-text-theme-muted h-8 w-8"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
          />
        </SvgIcon>
      </div>
      <h3 className="text-text-theme-primary mb-2 text-lg font-semibold">
        Progression Unavailable
      </h3>
      <p className="text-text-theme-secondary mx-auto max-w-md text-sm">
        {!isPersistent
          ? 'Statblock pilots do not track progression. They are intended for quick NPC creation.'
          : `This pilot is ${pilot.status.toLowerCase()} and cannot advance skills or abilities.`}
      </p>
    </Card>
  );
}

function ProgressionColumn({
  pilot,
  isPersistent,
  isActive,
  onUpdate,
}: {
  readonly pilot: IPilot;
  readonly isPersistent: boolean;
  readonly isActive: boolean;
  readonly onUpdate: () => void;
}): React.ReactElement {
  return (
    <div className="lg:col-span-2">
      {isPersistent && isActive ? (
        <PilotProgressionPanel pilot={pilot} onUpdate={onUpdate} />
      ) : (
        <ProgressionUnavailableCard pilot={pilot} isPersistent={isPersistent} />
      )}
    </div>
  );
}

export function PilotOverviewTab({
  pilot,
  pilotId,
  onUpdate,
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

  // Phase 5 Wave 3 — Read-only SPA summary. The progression panel on the
  // right hosts the Wave 2a editor; this card mirrors what the printed
  // record sheet shows so players can quickly review their loadout.
  // Empty state: rendered as `null` so the column collapses cleanly.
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
      {/* Left Column - Pilot Info */}
      <div className="space-y-6 lg:col-span-1">
        <IdentityCard pilot={pilot} isPersistent={isPersistent} />
        <SkillsCard pilot={pilot} />
        <WoundsCard wounds={pilot.wounds} />

        {/* Career Stats Card */}
        <CareerStatsCard careerStats={careerStats} />

        {/* Special Abilities Summary — Phase 5 Wave 3 (read-only) */}
        <SpecialAbilitiesCard spaEntries={spaEntries} />

        {/* Awards Section */}
        {isPersistent && (
          <AwardGrid pilotId={pilotId!} showUnearned={true} columns={3} />
        )}
        {isPersistent && <AwardProgress pilotId={pilotId} />}
      </div>

      <ProgressionColumn
        pilot={pilot}
        isPersistent={isPersistent}
        isActive={isActive}
        onUpdate={onUpdate}
      />
    </div>
  );
}
