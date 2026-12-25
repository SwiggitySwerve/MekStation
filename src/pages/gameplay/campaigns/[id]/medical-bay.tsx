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
import { withInjuryDays } from '@/lib/campaign/medical/healing';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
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
  const advanced = campaign.options.medicalSystem === MedicalSystem.ADVANCED;
  const alternate = campaign.options.medicalSystem === MedicalSystem.ALTERNATE;
  const rows = selectMedicalBay(campaign, pilots);
  const medicalBay =
    advanced || alternate ? withInjuryDays(rows, pilots) : rows;
  const frame = {
    title: 'Medical Bay',
    subtitle: medicalBay.length
      ? `${campaign.name} — ${medicalBay.length} ${medicalBay.length === 1 ? 'pilot' : 'pilots'} in care`
      : campaign.name,
    currentPage: 'medical-bay',
    coopRouteId: 'medical-bay',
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
            campaignId={campaign.id}
            advanced={advanced}
            alternate={alternate}
            renderCare={(pilotId) => <PatientCare pilotId={pilotId} />}
          />
          <PermanentInjuries />
        </div>
      )}
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
