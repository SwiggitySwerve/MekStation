import React, { useEffect, useState } from 'react';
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
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop';
import { PersonnelSidePanel } from '@/components/campaign/personnel/PersonnelSidePanel';
import { PrisonersCard } from '@/components/campaign/personnel/PrisonersCard';
import { UnitPilotPicker } from '@/components/campaign/personnel/UnitPilotPicker';
import { Card, EmptyState, PageLayout } from '@/components/ui';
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
import { usePilotStore } from '@/stores/usePilotStore';

// =============================================================================
// Pilot Roster Row
// =============================================================================

interface PilotRosterRowProps {
  pilot: ICampaignRosterEntry;
  unitName?: string;
  isSelected: boolean;
  onClick: () => void;
}

function PilotRosterRow({
  pilot,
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
            {pilot.pilotName}
          </h3>
          <p className="text-text-theme-secondary mt-1 text-xs">
            {pilot.status} · XP {xp} · Wounds {pilot.wounds}/6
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
// Main Page Component
// =============================================================================

export default function PersonnelPage(): React.ReactElement {
  const shell = useCampaignPageShell('Personnel');
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const [selectedPilotId, setSelectedPilotId] = useState<string | null>(null);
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
  const selected = pilots.find((pilot) => pilot.pilotId === selectedPilotId);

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
            {pilots.map((pilot) => (
              <PilotRosterRow
                key={pilot.pilotId}
                pilot={pilot}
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
            {selectedPilotId ? (
              <PersonnelSidePanel
                pilotId={selectedPilotId}
                isOpen={selectedPilotId !== null}
                onClose={() => setSelectedPilotId(null)}
                campaignTerms={{
                  traits: selected?.traits,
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
