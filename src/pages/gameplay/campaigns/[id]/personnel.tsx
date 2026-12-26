import React, { useEffect, useRef, useState } from 'react';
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
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { PILOT_STATUS_LABEL } from '@/components/campaign/campaignStatusLabels';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { CapturedPeopleCard } from '@/components/campaign/personnel/CapturedPeopleCard';
import { PersonnelSidePanel } from '@/components/campaign/personnel/PersonnelSidePanel';
import { PrisonersCard } from '@/components/campaign/personnel/PrisonersCard';
import { UnitPilotPicker } from '@/components/campaign/personnel/UnitPilotPicker';
import { getPilotStatusStyles } from '@/components/campaign/RosterStateCards';
import { Badge, EmptyState, PageLayout, TabPanel, Tabs } from '@/components/ui';
import { calculateAge } from '@/lib/campaign/events/eventProbability';
import {
  effectiveFatigue,
  fatigueLevel,
  fatigueOptions,
  type FatigueLevel,
} from '@/lib/campaign/fatigue/fatigue';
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
  [CampaignPilotStatus.OnLeave]: 'On Leave',
  [CampaignPilotStatus.MIA]: 'Missing',
  [CampaignPilotStatus.KIA]: 'Killed',
};

const FATIGUE_BADGE: Readonly<
  Record<FatigueLevel, { label: string; variant: 'warning' | 'red' }>
> = {
  tired: { label: 'Tired', variant: 'warning' },
  fatigued: { label: 'Fatigued', variant: 'warning' },
  exhausted: { label: 'Exhausted', variant: 'red' },
  critical: { label: 'Critical Fatigue', variant: 'red' },
};

function FatigueBadge({
  level,
}: {
  readonly level?: FatigueLevel;
}): React.ReactElement | null {
  return level ? (
    <Badge variant={FATIGUE_BADGE[level].variant}>
      {FATIGUE_BADGE[level].label}
    </Badge>
  ) : null;
}

interface PilotRosterRowProps {
  pilot: ICampaignRosterEntry;
  /** Absent while no birth date is known. */
  age?: number;
  unitName?: string;
  /** Absent while rested or while the campaign has fatigue off. */
  fatigue?: FatigueLevel;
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
  fatigue,
  isSelected,
  onClick,
}: PilotRosterRowProps): React.ReactElement {
  const xp = useSpendableXp(pilot);
  return (
    <CampaignRow
      onSelect={onClick}
      selected={isSelected}
      data-testid={`pilot-row-${pilot.pilotId}`}
      title={
        <>
          <RankPrefix entry={pilot} />
          {pilot.pilotName}
        </>
      }
      facts={
        <>
          {holdsCommand(pilot) && (
            <CampaignFact icon="award" word="Post">
              Commander
            </CampaignFact>
          )}
          <span>
            {[pilot.primaryRole, pilot.secondaryRole]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {age !== undefined && <span>Age {age}</span>}
          <CampaignFact icon="star" word="XP">
            {xp}
          </CampaignFact>
          <CampaignFact icon="wound" word="Wounds">
            {pilot.wounds}/6
          </CampaignFact>
          {pilot.departureReason && <span>Has {pilot.departureReason}</span>}
          {pilot.assignedUnitId && (
            <CampaignFact icon="mech" word="Unit">
              {unitName ?? pilot.assignedUnitId}
            </CampaignFact>
          )}
        </>
      }
      actions={
        <>
          <FatigueBadge level={fatigue} />
          {pilot.isBondsman && <Badge variant="cyan">Bondsman</Badge>}
          <Badge variant={getPilotStatusStyles(pilot.status).badge}>
            {STATUS_LABEL[pilot.status]}
          </Badge>
        </>
      }
    />
  );
}

/** Joins the status tabs to the list below them. */
const STATUS_TABS_ID = 'personnel-status';

// =============================================================================
// Main Page Component
// =============================================================================

export default function PersonnelPage(): React.ReactElement {
  const shell = useCampaignPageShell('Personnel');
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const [selectedPilotId, setSelectedPilotId] = useState<
    string | null | undefined
  >();
  const [statusFilter, setStatusFilter] = useState<CampaignPilotStatus | null>(
    null,
  );
  const vaultPilots = usePilotStore((state) => state.pilots);
  const panelRef = useRef<HTMLDivElement>(null);
  const openCampaignId = shell.campaign?.id;

  // Loads the pilots as well: this page reads their skills and experience.
  useEffect(() => {
    if (!openCampaignId) return;
    void syncCampaignPilotRecords().then(() => {
      const vault = usePilotStore.getState();
      return vault.vaultLoaded ? undefined : vault.loadPilots();
    });
  }, [openCampaignId, pilots]);

  // The person's panel takes the place of the list, which may be scrolled down.
  useEffect(() => {
    if (selectedPilotId)
      panelRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedPilotId]);

  const pending = renderPendingCampaignPage(shell, {
    title: 'Personnel',
    subtitle: 'Loading personnel...',
  });
  if (pending) return pending;

  const campaign = getLoadedCampaign(shell);
  const { intent, unit: intentUnitId, pilot: linkedPilotId } = shell.query;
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
  // A link to a person opens them until somebody else is picked or closed.
  const openPilotId =
    selectedPilotId === undefined ? linkedPilotId : selectedPilotId;
  const selected = shown.find((pilot) => pilot.pilotId === openPilotId);
  const vault = buildPilotLookup(vaultPilots);
  const ageOf = (pilot: ICampaignRosterEntry) => {
    const birthDate = birthDateOf(pilot, vault.get(pilot.pilotId));
    return birthDate
      ? calculateAge(birthDate, new Date(campaign.currentDate).toISOString())
      : undefined;
  };

  const { useFatigue } = fatigueOptions(campaign);
  const fatigueOf = (pilot: ICampaignRosterEntry) =>
    (useFatigue &&
      fatigueLevel(
        effectiveFatigue(pilot, vault.get(pilot.pilotId) ?? null, campaign),
      )) ||
    undefined;

  const roster = (
    <ul className="space-y-2">
      {shown.map((pilot) => (
        <PilotRosterRow
          key={pilot.pilotId}
          pilot={pilot}
          age={ageOf(pilot)}
          fatigue={fatigueOf(pilot)}
          unitName={
            units.find((unit) => unit.unitId === pilot.assignedUnitId)?.unitName
          }
          isSelected={selected?.pilotId === pilot.pilotId}
          onClick={() => setSelectedPilotId(pilot.pilotId)}
        />
      ))}
    </ul>
  );

  return (
    <PageLayout
      title="Personnel"
      subtitle={campaign.name}
      maxWidth="wide"
      breadcrumbs={shell.breadcrumbs}
      hideBreadcrumbsOnPhone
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
        <HostOnly to="assign pilots">
          <UnitPilotPicker
            unitId={intentUnitId}
            badgeOf={(pilot) => <FatigueBadge level={fatigueOf(pilot)} />}
          />
        </HostOnly>
      )}
      <CapturedPeopleCard campaign={campaign} />
      <PrisonersCard campaign={campaign} />
      {pilots.length === 0 ? (
        <EmptyState
          title="No Pilots in This Campaign Roster"
          message="Add pilots during campaign creation to see them here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_3fr]">
          {/* Left: pilot roster grid; on a phone the open person replaces it. */}
          <div className={selected ? 'hidden lg:block' : undefined}>
            {statuses.length > 1 && (
              <Tabs
                idBase={STATUS_TABS_ID}
                label="Status"
                className="mb-3"
                tabs={[null, ...statuses].map((id) => ({
                  id: id ?? 'all',
                  label: id === null ? 'All' : STATUS_LABEL[id],
                  count: pilots.filter(
                    (pilot) => id === null || pilot.status === id,
                  ).length,
                }))}
                active={status ?? 'all'}
                onChange={(id) =>
                  setStatusFilter(statuses.find((one) => one === id) ?? null)
                }
              />
            )}
            {statuses.length > 1 ? (
              <TabPanel idBase={STATUS_TABS_ID} active={status ?? 'all'}>
                {roster}
              </TabPanel>
            ) : (
              roster
            )}
          </div>

          {/* Right: side panel column */}
          <div ref={panelRef} className="lg:sticky lg:top-4 lg:self-start">
            {selected ? (
              <PersonnelSidePanel
                pilotId={selected.pilotId}
                isOpen
                onClose={() => setSelectedPilotId(null)}
                campaignTerms={{
                  traits: selected.traits,
                  xpCostMultiplier: campaign.options.xpCostMultiplier,
                  useTradeSkills: campaign.options.useTradeSkills,
                  ...(campaign.options.trainingCostsMoney && {
                    trainingCostsMoney: true,
                    trainingCostMultiplier:
                      campaign.options.trainingCostMultiplier,
                    funds: campaign.finances.balance.amount,
                  }),
                }}
                readOnlyReason={
                  campaign.coopSession?.mode === 'guest'
                    ? 'Only the host can spend experience in this campaign.'
                    : undefined
                }
              />
            ) : (
              <EmptyState title="Select a pilot to view progression, abilities, and assignment." />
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
