/**
 * The Edge and the abilities a doctor can buy, with their prices. For someone
 * who treats patients as a second job it is the Edge alone, and nothing while
 * that is off and they have none.
 */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, Notice } from '@/components/ui';
import {
  DOCTOR_ABILITIES,
  doctorAbilityCost,
  doctorAbilityRefusal,
  edgeCost,
  edgeLeft,
  hasDoctorAbility,
  isFullTimeDoctor,
  MAXIMUM_EDGE,
} from '@/lib/campaign/medical/doctorAbilities';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';
import { rosterRefusal } from '@/stores/campaign/campaignPilotAssignment';
import { useSpendableXp } from '@/stores/campaign/campaignPilotRecords';
import { buyDoctorAbility, buyEdge } from '@/stores/campaign/doctorActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotSelector } from '@/stores/usePilotStore';

export function DoctorAbilities({
  pilotId,
}: {
  readonly pilotId: string;
}): React.ReactElement | null {
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const campaignStore = useCampaignStore();
  const campaign = useStore(campaignStore, (state) => state.campaign);
  // Read so that the buttons follow a running day.
  useStore(campaignStore, (state) => state.dayAdvanceInFlight);
  const xp = useSpendableXp({ pilotId, xp: entry?.xp ?? 0 });
  // Until the records are loaded nobody is known to be without one.
  const loaded = usePilotSelector((state) => state.vaultLoaded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!entry || !campaign) return null;

  const { options, currentDate } = campaign;
  const edge = entry.edge ?? 0;
  const sellsEdge = options.useSupportEdge || edge > 0;
  const fullTime = isFullTimeDoctor(entry);
  if (!fullTime && !sellsEdge) return null;
  const guest = campaign.coopSession?.mode === 'guest';
  const blocked =
    busy ||
    (!fullTime && !loaded) ||
    !!rosterRefusal() ||
    !isRosterPilotSalaryEligible(entry);
  const buyButton = (cost: number, buy: () => void, refusal?: string) =>
    !guest && (
      <Button
        variant="secondary"
        disabled={blocked || !!refusal || xp < cost}
        onClick={buy}
      >
        Buy ({cost} XP)
      </Button>
    );
  const buyPoint = async () => {
    setBusy(true);
    setError((await buyEdge(pilotId)).reason);
    setBusy(false);
  };

  return (
    <CampaignPanel title="Doctor Abilities" level={3}>
      <div className="space-y-2">
        <Notice>{error}</Notice>
        <p className="text-text-theme-secondary flex text-sm">
          <CampaignFact icon="star" word="Experience Points">
            {xp} XP
          </CampaignFact>
        </p>
        <ul className="space-y-2">
          {sellsEdge && (
            <CampaignRow
              level={4}
              title="Edge"
              facts={
                edge > 0 && (
                  <span>
                    {edgeLeft(entry, currentDate)} of {edge} left
                  </span>
                )
              }
              actions={
                options.useSupportEdge &&
                edge < MAXIMUM_EDGE &&
                buyButton(edgeCost(options), () => void buyPoint())
              }
            >
              <p className="text-text-theme-secondary text-sm">
                {options.useSupportEdge
                  ? 'A treatment that goes wrong is rolled again, once for each point. Used points come back after every Monday.'
                  : 'Edge For Doctors is off in the options. These points are kept, and count again when it is on.'}
              </p>
            </CampaignRow>
          )}
          {(fullTime ? DOCTOR_ABILITIES : []).map((ability) => {
            const { id, name, description } = ability;
            const owned = hasDoctorAbility(entry, id);
            const refusal = doctorAbilityRefusal(entry, ability);
            return (
              <CampaignRow
                key={id}
                level={4}
                title={name}
                actions={
                  owned ? (
                    <Badge variant="amber">Owned</Badge>
                  ) : (
                    buyButton(
                      doctorAbilityCost(ability, options),
                      () => setError(buyDoctorAbility(pilotId, id).reason),
                      refusal,
                    )
                  )
                }
              >
                <p className="text-text-theme-secondary text-sm">
                  {description}
                </p>
                {!owned && refusal && (
                  <p className="text-sm text-amber-300">{refusal}</p>
                )}
              </CampaignRow>
            );
          })}
        </ul>
        {fullTime && options.medicalSystem !== MedicalSystem.ALTERNATE && (
          <p className="text-text-theme-secondary text-sm">
            The abilities need the Alternate medical system
            {options.useSupportEdge ? '; Edge does not' : ''}.
          </p>
        )}
      </div>
    </CampaignPanel>
  );
}
