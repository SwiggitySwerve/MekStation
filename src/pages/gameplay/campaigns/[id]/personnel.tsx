import React, { useEffect, useState } from 'react';
import { useStore } from 'zustand';
/**
 * Campaign Personnel Page
 * Manage pilot roster for the campaign.
 *
 * Reads from `useCampaignRosterStore.pilots` (the live `ICampaignRosterEntry`
 * records written at campaign creation), NOT from a campaign-level personnel
 * map. The legacy personnel sub-store was deleted in
 * `migrate-personnel-to-roster-employment` Phase 5 — see council decision
 * below for the architectural reason.
 *
 * Pilot data (skills, abilities, XP) resolves via vault join through
 * `usePilotById` inside the side panel. The XP-spend mechanic flows through
 * the existing `usePilotStore` actions, which already POST to the correct
 * routes.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { PILOT_STATUS_LABEL } from '@/components/campaign/campaignStatusLabels';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop';
import { CapturedPeopleCard } from '@/components/campaign/personnel/CapturedPeopleCard';
import { PersonnelSidePanel } from '@/components/campaign/personnel/PersonnelSidePanel';
import { PrisonersCard } from '@/components/campaign/personnel/PrisonersCard';
import { UnitPilotPicker } from '@/components/campaign/personnel/UnitPilotPicker';
import { Button, Card, EmptyState, PageLayout } from '@/components/ui';
import { calculateAge } from '@/lib/campaign/events/eventProbability';
import { holdsCommand } from '@/lib/campaign/personnel/statusRules';
import { birthDateOf } from '@/lib/campaign/progression/aging';
import {
  getRankName,
  namedRankIndexes,
} from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import {
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  syncCampaignPilotRecords,
  useSpendableXp,
} from '@/stores/campaign/campaignPilotRecords';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

// =============================================================================
// Pilot Roster Row
// =============================================================================

const STATUS_LABEL: Readonly<Record<CampaignPilotStatus, string>> = {
  ...PILOT_STATUS_LABEL,
  [CampaignPilotStatus.MIA]: 'Missing',
  [CampaignPilotStatus.KIA]: 'Killed',
};

interface PilotRosterRowProps {
  pilot: ICampaignRosterEntry;
  /** Absent while no birth date is known. */
  age?: number;
  unitName?: string;
  isSelected: boolean;
  onClick: () => void;
}

/** The rank name before a name, for a rank above 0 that has one. */
function RankPrefix({
  entry,
}: {
  readonly entry: ICampaignRosterEntry;
}): React.ReactElement | null {
  const code = useStore(
    useCampaignStore(),
    (state) => state.campaign?.options.rankSystemCode,
  );
  const rankSystem = campaignRankSystem(code);
  const named = namedRankIndexes(entry.primaryRole, rankSystem);
  return entry.rankIndex > 0 && named.includes(entry.rankIndex) ? (
    <>{getRankName(entry, rankSystem)} </>
  ) : null;
}

function PilotRosterRow({
  pilot,
  age,
  unitName,
  isSelected,
  onClick,
}: PilotRosterRowProps): React.ReactElement {
  const xp = useSpendableXp(pilot);
  return (
    <Card
      className={`cursor-pointer p-4 transition-colors ${
        isSelected ? 'border-accent border-2' : 'hover:border-accent/50'
      }`}
      onClick={onClick}
      data-testid={`pilot-row-${pilot.pilotId}`}
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-text-theme-primary text-base font-semibold">
            <RankPrefix entry={pilot} />
            {pilot.pilotName}
          </h3>
          <p className="text-text-theme-secondary mt-1 text-xs">
            {holdsCommand(pilot) && 'Commander · '}
            {STATUS_LABEL[pilot.status]}
            {age !== undefined && ` · Age ${age}`} · XP {xp} · Wounds{' '}
            {pilot.wounds}/6
          </p>
        </div>
        {pilot.assignedUnitId && (
          <span className="text-text-theme-muted text-xs">
            {unitName ?? pilot.assignedUnitId}
          </span>
        )}
      </div>
    </Card>
  );
}

// =============================================================================
// Status Filter
// =============================================================================

interface StatusFilterProps {
  pilots: readonly ICampaignRosterEntry[];
  /** The statuses somebody has, in the order they are offered. */
  statuses: readonly CampaignPilotStatus[];
  /** Null shows everybody. */
  value: CampaignPilotStatus | null;
  onChange: (status: CampaignPilotStatus | null) => void;
}

/** One button for everybody and one for each status, each with its count. */
function StatusFilter({
  pilots,
  statuses,
  value,
  onChange,
}: StatusFilterProps): React.ReactElement {
  return (
    <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
      {[null, ...statuses].map((status) => (
        <Button
          key={status ?? 'all'}
          variant={value === status ? 'primary' : 'secondary'}
          className="min-h-11"
          aria-pressed={value === status}
          onClick={() => onChange(status)}
        >
          {status === null ? 'All' : STATUS_LABEL[status]} (
          {
            pilots.filter((pilot) => status === null || pilot.status === status)
              .length
          }
          )
        </Button>
      ))}
    </div>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function PersonnelPage(): React.ReactElement {
  const shell = useCampaignPageShell('Personnel');
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const [selectedPilotId, setSelectedPilotId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<CampaignPilotStatus | null>(
    null,
  );
  const vaultPilots = usePilotStore((state) => state.pilots);
  const openCampaignId = shell.campaign?.id;

  // Loads the pilots as well: this page reads their skills and experience.
  useEffect(() => {
    if (!openCampaignId) return;
    void syncCampaignPilotRecords().then(() => {
      const vault = usePilotStore.getState();
      return vault.vaultLoaded ? undefined : vault.loadPilots();
    });
  }, [openCampaignId, pilots]);

  const pending = renderPendingCampaignPage(shell, {
    title: 'Personnel',
    subtitle: 'Loading personnel...',
  });
  if (pending) return pending;

  const campaign = getLoadedCampaign(shell);
  const { intent, unit: intentUnitId } = shell.query;
  const statuses = Object.values(CampaignPilotStatus).filter((status) =>
    pilots.some((pilot) => pilot.status === status),
  );
  // Everybody is shown once nobody has the chosen status any more.
  const status =
    statuses.length > 1 && statuses.includes(statusFilter!)
      ? statusFilter
      : null;
  const shown = pilots.filter(
    (pilot) => status === null || pilot.status === status,
  );
  const selected = shown.find((pilot) => pilot.pilotId === selectedPilotId);
  const vault = buildPilotLookup(vaultPilots);
  const ageOf = (pilot: ICampaignRosterEntry) => {
    const birthDate = birthDateOf(pilot, vault.get(pilot.pilotId));
    return birthDate
      ? calculateAge(birthDate, new Date(campaign.currentDate).toISOString())
      : undefined;
  };

  return (
    <PageLayout
      title="Personnel"
      subtitle={`${campaign.name} — ${pilots.length} pilots`}
      maxWidth="wide"
      breadcrumbs={shell.breadcrumbs}
    >
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="personnel"
        coopSession={campaign.coopSession}
      />

      <CampaignCoopRouteSurfaceConnected
        campaign={campaign}
        routeId="personnel"
      />
      {intent === 'assign-pilot' && typeof intentUnitId === 'string' && (
        <UnitPilotPicker unitId={intentUnitId} />
      )}
      <CapturedPeopleCard campaign={campaign} />
      <PrisonersCard campaign={campaign} />
      {pilots.length === 0 ? (
        <EmptyState
          title="No pilots in this campaign roster"
          message="Add pilots during campaign creation to see them here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_3fr]">
          {/* Left: pilot roster grid */}
          <div className="space-y-3">
            {statuses.length > 1 && (
              <StatusFilter
                pilots={pilots}
                statuses={statuses}
                value={status}
                onChange={setStatusFilter}
              />
            )}
            {shown.map((pilot) => (
              <PilotRosterRow
                key={pilot.pilotId}
                pilot={pilot}
                age={ageOf(pilot)}
                unitName={
                  units.find((unit) => unit.unitId === pilot.assignedUnitId)
                    ?.unitName
                }
                isSelected={selectedPilotId === pilot.pilotId}
                onClick={() => setSelectedPilotId(pilot.pilotId)}
              />
            ))}
          </div>

          {/* Right: side panel column */}
          <div className="lg:sticky lg:top-4 lg:self-start">
            {selected ? (
              <PersonnelSidePanel
                pilotId={selected.pilotId}
                isOpen
                onClose={() => setSelectedPilotId(null)}
                campaignTerms={{
                  traits: selected.traits,
                  xpCostMultiplier: campaign.options.xpCostMultiplier,
                }}
                readOnlyReason={
                  campaign.coopSession?.mode === 'guest'
                    ? 'Only the host can spend experience in this campaign.'
                    : undefined
                }
              />
            ) : (
              <Card className="border-border-theme-subtle border-2 border-dashed p-8 text-center">
                <p className="text-text-theme-secondary text-sm">
                  Select a pilot to view progression, abilities, and assignment.
                </p>
              </Card>
            )}
          </div>
        </div>
      )}
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}
