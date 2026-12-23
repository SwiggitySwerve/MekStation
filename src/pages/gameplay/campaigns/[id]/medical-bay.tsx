/**
 * Campaign Medical Bay Page
 *
 * The injured pilots with their care, then people back on duty who still have
 * an injury that only surgery can help.
 */

import React from 'react';

import { MedicalBay } from '@/components/campaign/bays/MedicalBay';
import {
  PatientCare,
  PermanentInjuries,
} from '@/components/campaign/bays/PatientCare';
import { selectMedicalBay } from '@/lib/campaign/bays/campaignBaySelectors';
import * as CampaignShell from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const MEDICAL_BAY_LOADING = {
  title: 'Medical Bay',
  subtitle: 'Loading bay...',
  variant: 'bay',
} as const;

export default function MedicalBayPage(): React.ReactElement {
  const shell = CampaignShell.useCampaignPageShell('Medical Bay');
  const loadStatus = CampaignShell.useCampaignLoadStatus();
  const pilots = useCampaignRosterStore((state) => state.pilots);

  const pendingPage = CampaignShell.renderPendingCampaignPage(
    shell,
    MEDICAL_BAY_LOADING,
  );
  if (pendingPage) return pendingPage;

  const campaign = CampaignShell.getLoadedCampaign(shell);
  const medicalBay = selectMedicalBay(campaign, pilots);
  const frame = {
    title: 'Medical Bay',
    subtitle: `${campaign.name} — ${medicalBay.length} pilots in care`,
    currentPage: 'medical-bay',
  } as const;
  const saveError = CampaignShell.renderCampaignBaySaveError(
    campaign.id,
    loadStatus,
  );

  return (
    <CampaignShell.CampaignPageFrameFromShell shell={shell} frame={frame}>
      {saveError ?? (
        <div className="space-y-6">
          <MedicalBay
            medicalBay={medicalBay}
            renderCare={(pilotId) => <PatientCare pilotId={pilotId} />}
          />
          <PermanentInjuries />
        </div>
      )}
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
