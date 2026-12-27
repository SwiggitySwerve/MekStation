/**
 * The campaign personnel page's panel for one person. Without a vault pilot
 * (support staff, or a stale reference) Progression and Abilities explain why
 * they are empty; Assignment and Service work from the roster entry.
 */

import React, { useState } from 'react';

import type { TradeSkillRule } from '@/lib/campaign/personnel/tradeTraining';
import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { PilotAbilitiesPanel } from '@/components/pilots/PilotAbilitiesPanel';
import { PilotProgressionPanel } from '@/components/pilots/PilotProgressionPanel';
import { Button, TabPanel, Tabs } from '@/components/ui';
import { isFullTimeDoctor } from '@/lib/campaign/medical/doctorAbilities';
import {
  isDoctor,
  supportSkillText,
} from '@/lib/campaign/personnel/supportSkills';
import { laterTrades, recordTrade } from '@/lib/campaign/personnel/tradeSkills';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotById } from '@/stores/usePilotStore';

import { CommandSkills } from './CommandSkills';
import { CrewAssignmentPanel } from './CrewAssignmentPanel';
import { DoctorAbilities } from './DoctorAbilities';
import { ImplantShop } from './ImplantShop';
import { ServicePanel } from './ServicePanel';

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
  /** Close handler — called when the close button is clicked */
  onClose: () => void;
  /** The campaign's price terms for this pilot's upgrades. */
  campaignTerms?: CampaignSkillTerms & TradeSkillRule;
  /** Only the owner of a campaign spends its pilots' experience. */
  readOnlyReason?: string;
}

export function PersonnelSidePanel({
  pilotId,
  onClose,
  campaignTerms,
  readOnlyReason,
}: PersonnelSidePanelProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<Tab>('progression');
  const pilot = usePilotById(pilotId);
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );

  const renderReadOnly = (): React.ReactElement => (
    <p className="text-text-theme-secondary p-4 text-sm">{readOnlyReason}</p>
  );

  // Only people who can fight have a pilot record.
  const skill = entry && supportSkillText(entry);
  const noRecord = (
    <p className="text-text-theme-secondary p-4 text-sm">
      {skill
        ? `${entry.primaryRole}, ${skill}. ${isFullTimeDoctor(entry) ? 'Training is on the Service tab, abilities on the Abilities tab.' : 'Skills and abilities can be bought for combat crew only.'}`
        : 'Pilot not found in vault — this campaign may reference a deleted pilot.'}
    </p>
  );

  const renderProgression = (): React.ReactElement => {
    if (readOnlyReason) return renderReadOnly();
    if (!pilot) return noRecord;
    return (
      <>
        <PilotProgressionPanel
          pilot={pilot}
          campaignTerms={campaignTerms}
          trade={
            entry &&
            laterTrades(entry, pilot.skills, campaignTerms ?? {}).length > 0
              ? recordTrade(entry)
              : undefined
          }
        />
        <div className="mt-4">
          <CommandSkills pilotId={pilotId} />
        </div>
      </>
    );
  };

  const renderAbilities = (): React.ReactElement => {
    if (readOnlyReason) return renderReadOnly();
    const doctor = entry && isDoctor(entry) && (
      <DoctorAbilities key={pilotId} pilotId={pilotId} />
    );
    if (!pilot)
      return (
        <>
          {!(entry && isFullTimeDoctor(entry)) && noRecord}
          {doctor}
        </>
      );
    return (
      <>
        <PilotAbilitiesPanel pilot={pilot} isCreationFlow={false} />
        <ImplantShop pilotId={pilotId} />
        {doctor}
      </>
    );
  };

  return (
    <CampaignPanel
      title={pilot?.name ?? entry?.pilotName ?? 'Pilot'}
      data-testid="personnel-side-panel"
      actions={
        <Button
          variant="ghost"
          onClick={onClose}
          data-testid="personnel-side-panel-close"
        >
          Close
        </Button>
      }
    >
      <Tabs
        idBase={TABS_ID}
        label="Pilot Details"
        tabs={TABS}
        active={activeTab}
        onChange={setActiveTab}
      />

      {/* Keyed by person, so one's refusals and drafts stay with them. */}
      <TabPanel
        key={pilotId}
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
    </CampaignPanel>
  );
}
