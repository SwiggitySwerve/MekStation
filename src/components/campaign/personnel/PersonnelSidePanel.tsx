/**
 * Personnel Side Panel — campaign roster pilot drilldown.
 *
 * Mounts within the campaign personnel page when a pilot row is clicked.
 * Surfaces four tabs:
 *   - Progression — wraps the existing PilotProgressionPanel
 *   - Abilities   — wraps the existing PilotAbilitiesPanel, then ImplantShop
 *   - Assignment  — CrewAssignmentPanel, over this campaign's roster
 *   - Service     — ServicePanel: rank, time in rank and shares
 *
 * Resolves the vault `IPilot` via the existing `usePilotById` selector hook.
 * Without a vault pilot (support staff, or a stale reference), the
 * Progression and Abilities tabs render an explanatory message; Assignment
 * and Service still render since they work from the roster entry.
 */

import React, { useState } from 'react';

import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import { PilotAbilitiesPanel } from '@/components/pilots/PilotAbilitiesPanel';
import { PilotProgressionPanel } from '@/components/pilots/PilotProgressionPanel';
import { Button, Card, TabPanel, Tabs } from '@/components/ui';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotById } from '@/stores/usePilotStore';

import { CrewAssignmentPanel } from './CrewAssignmentPanel';
import { ImplantShop } from './ImplantShop';
import { ServicePanel } from './ServicePanel';

// =============================================================================
// Types
// =============================================================================

type Tab = 'progression' | 'abilities' | 'assignment' | 'service';

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'progression', label: 'Progression' },
  { id: 'abilities', label: 'Abilities' },
  { id: 'assignment', label: 'Assignment' },
  { id: 'service', label: 'Service' },
];

/** Joins the tabs to the panel below them. */
const TABS_ID = 'personnel-side-panel';

interface PersonnelSidePanelProps {
  /** Vault pilot id (from ICampaignRosterEntry.pilotId) */
  pilotId: string;
  /** Whether the panel is mounted/visible */
  isOpen: boolean;
  /** Close handler — called when the close button is clicked */
  onClose: () => void;
  /** The campaign's price terms for this pilot's upgrades. */
  campaignTerms?: CampaignSkillTerms;
  /** Only the owner of a campaign spends its pilots' experience. */
  readOnlyReason?: string;
}

// =============================================================================
// Component
// =============================================================================

export function PersonnelSidePanel({
  pilotId,
  isOpen,
  onClose,
  campaignTerms,
  readOnlyReason,
}: PersonnelSidePanelProps): React.ReactElement | null {
  const [activeTab, setActiveTab] = useState<Tab>('progression');
  const pilot = usePilotById(pilotId);
  const rosterName = useCampaignRosterStore(
    (state) =>
      state.pilots.find((entry) => entry.pilotId === pilotId)?.pilotName,
  );

  if (!isOpen) {
    return null;
  }

  const renderReadOnly = (): React.ReactElement => (
    <p className="text-text-theme-secondary p-4 text-sm">{readOnlyReason}</p>
  );

  const renderProgression = (): React.ReactElement => {
    if (readOnlyReason) return renderReadOnly();
    if (!pilot) {
      return (
        <p className="text-text-theme-secondary p-4 text-sm">
          Pilot not found in vault — this campaign may reference a deleted
          pilot.
        </p>
      );
    }
    return (
      <PilotProgressionPanel pilot={pilot} campaignTerms={campaignTerms} />
    );
  };

  const renderAbilities = (): React.ReactElement => {
    if (readOnlyReason) return renderReadOnly();
    if (!pilot) {
      return (
        <p className="text-text-theme-secondary p-4 text-sm">
          Pilot not found in vault — this campaign may reference a deleted
          pilot.
        </p>
      );
    }
    return (
      <>
        <PilotAbilitiesPanel pilot={pilot} isCreationFlow={false} />
        <ImplantShop pilotId={pilotId} />
      </>
    );
  };

  return (
    <Card
      className="border-border-theme bg-surface-deep flex flex-col gap-4 border p-4"
      data-testid="personnel-side-panel"
    >
      {/* Header with close button */}
      <div className="flex items-center justify-between">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          {pilot?.name ?? rosterName ?? 'Pilot'}
        </h2>
        <Button
          variant="secondary"
          size="sm"
          onClick={onClose}
          data-testid="personnel-side-panel-close"
        >
          Close
        </Button>
      </div>

      <Tabs
        idBase={TABS_ID}
        label="Pilot details"
        tabs={TABS}
        active={activeTab}
        onChange={setActiveTab}
      />

      {/* Tab body */}
      <TabPanel
        idBase={TABS_ID}
        active={activeTab}
        data-testid={`personnel-side-panel-tab-${activeTab}`}
      >
        {activeTab === 'progression' && renderProgression()}
        {activeTab === 'abilities' && renderAbilities()}
        {activeTab === 'assignment' && (
          <CrewAssignmentPanel pilotId={pilotId} />
        )}
        {activeTab === 'service' && <ServicePanel pilotId={pilotId} />}
      </TabPanel>
    </Card>
  );
}
