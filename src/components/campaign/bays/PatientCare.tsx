/** One patient's injuries, their doctor and surgery. */
import Link from 'next/link';
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Button, Notice, Select } from '@/components/ui';
import { offeredRentals } from '@/lib/campaign/facilities/rentals';
import { theatreBeds } from '@/lib/campaign/facilities/theatres';
import { advancedOdds } from '@/lib/campaign/medical/advancedMedical';
import { bodyScore } from '@/lib/campaign/medical/alternateMedical';
import {
  assignDoctors,
  surgeryRefusal,
  workingDoctors,
} from '@/lib/campaign/medical/doctorCapacity';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import {
  isRosterPilotDeployable,
  isRosterPilotRecovering,
} from '@/lib/campaign/personnel/statusRules';
import { medicineTarget } from '@/lib/campaign/personnel/supportSkills';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import {
  chooseDoctor,
  orderSurgery,
} from '@/stores/campaign/campaignPersonnelActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotSelector } from '@/stores/usePilotStore';

function injuryState(injury: IInjury, system?: MedicalSystem): string {
  if (injury.surgeryOrdered) return 'surgery ordered for the next day';
  if (injury.hasProsthetic) return 'permanent, an implant makes up for it';
  if (injury.permanent) return 'permanent';
  const days = `${injury.daysToHeal} ${injury.daysToHeal === 1 ? 'day' : 'days'}`;
  if (system === MedicalSystem.ALTERNATE) return `final check in ${days}`;
  if (system !== MedicalSystem.ADVANCED) return `${days} of rest`;
  return `${days} to heal, ${injury.treated ? 'treated' : 'not yet treated'}`;
}

/** "Torn Muscle (back)"; a type that names its place does not repeat it. */
function injuryName({ type, location }: IInjury): string {
  const place = location.toLowerCase();
  return type.toLowerCase().includes(place) ? type : `${type} (${place})`;
}

const lasting = (entry: ICampaignRosterEntry) =>
  entry.injuries?.some(({ permanent }) => permanent) ?? false;

export function PatientCare({
  pilotId,
}: {
  readonly pilotId: string;
}): React.ReactElement | null {
  const entries = useCampaignRosterStore((state) => state.pilots);
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = buildPilotLookup(usePilotSelector((state) => state.pilots));
  const [error, setError] = useState<string>();

  const patient = entries.find((entry) => entry.pilotId === pilotId);
  if (!patient || !campaign) return null;
  const recovering = isRosterPilotRecovering(patient);
  const alive = recovering || isRosterPilotDeployable(patient);
  const doctors = workingDoctors(entries).filter(
    (doctor) => doctor.pilotId !== pilotId,
  );
  const beds = theatreBeds(campaign, { pilots: entries, units });
  const treated = assignDoctors(entries, pilots, campaign.options, beds);
  const treating = treated.get(pilotId);
  const system = campaign.options.medicalSystem;
  const advanced = system === MedicalSystem.ADVANCED;
  const alternate = system === MedicalSystem.ALTERNATE;
  /** What the doctor brings: odds under Advanced, else the number to roll. */
  const skill = (doctor: ICampaignRosterEntry) => {
    if (alternate)
      return `Surgery ${medicineTarget(doctor, pilots.get(doctor.pilotId) ?? null)}+`;
    if (!advanced)
      return `Medicine ${medicineTarget(doctor, pilots.get(doctor.pilotId) ?? null)}+`;
    const { mistake, quicker } = advancedOdds(doctor);
    return `Mistake ${mistake}%, Quicker ${quicker}%`;
  };
  const report = ({ reason }: { readonly reason?: string }) => setError(reason);
  let noDoctor = 'No doctor is fit to work, so only rest helps.';
  if (advanced)
    noDoctor = 'No doctor is fit to work, so untreated injuries may stall.';
  if (alternate)
    noDoctor =
      'No doctor is fit to work, so injuries only move on Mondays, on a Body roll.';
  const rentsBeds = offeredRentals(campaign.options).some(
    ({ kind }) => kind === 'hospitalBeds',
  );
  let noBed = 'Every doctor has as many patients as they can treat.';
  if (beds !== undefined && treated.size >= beds)
    noBed = `All ${beds} MASH beds are taken.`;
  const noTheater = beds === 0 && doctors.length > 0 && recovering;

  return (
    <div className="mt-3 space-y-3" data-testid={`patient-care-${pilotId}`}>
      {alternate && !treating && (
        <p className="text-text-theme-secondary text-sm">
          Body {bodyScore(patient, campaign.options)}, used for the rolls while
          no doctor treats them.
        </p>
      )}
      {!!patient.injuries?.length && (
        <ul className="space-y-2">
          {patient.injuries.map((injury) => {
            const refusal = surgeryRefusal(patient, injury.id, entries, pilots);
            return (
              <li
                key={injury.id}
                className="text-text-theme-primary flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
              >
                <span>
                  {injuryName(injury)}: {injuryState(injury, system)}
                </span>
                {alive && injury.permanent && !injury.hasProsthetic && (
                  <HostOnly>
                    <Button
                      variant="secondary"
                      disabled={!injury.surgeryOrdered && !!refusal}
                      aria-describedby={
                        !injury.surgeryOrdered && refusal
                          ? `surgery-refusal-${injury.id}`
                          : undefined
                      }
                      onClick={() =>
                        report(
                          orderSurgery(
                            pilotId,
                            injury.id,
                            !injury.surgeryOrdered,
                          ),
                        )
                      }
                    >
                      {injury.surgeryOrdered
                        ? 'Cancel Surgery'
                        : 'Order Surgery'}
                    </Button>
                  </HostOnly>
                )}
                {alive &&
                  injury.permanent &&
                  !injury.hasProsthetic &&
                  !injury.surgeryOrdered &&
                  refusal && (
                    <span
                      id={`surgery-refusal-${injury.id}`}
                      className="text-text-theme-secondary text-xs"
                    >
                      {refusal}
                    </span>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {alive && (recovering || lasting(patient)) && (
        <div className="max-w-md space-y-1">
          <HostOnly>
            <Select
              variant="compact"
              label="Doctor"
              value={patient.assignedDoctorId ?? ''}
              disabled={noTheater}
              onChange={({ target }) =>
                report(chooseDoctor(pilotId, target.value || undefined))
              }
            >
              <option value="">Automatic</option>
              {doctors.map((doctor) => (
                <option key={doctor.pilotId} value={doctor.pilotId}>
                  {doctor.pilotName} ({skill(doctor)})
                </option>
              ))}
            </Select>
          </HostOnly>
          {noTheater ? (
            <Notice tone="warning">
              Doctors need a working MASH theater on this contract.
              <HostOnly>
                {' '}
                Put one in a force
                {rentsBeds && (
                  <>
                    {' '}
                    or rent one on the{' '}
                    <Link
                      href={`/gameplay/campaigns/${campaign.id}/missions`}
                      prefetch={false}
                      className="underline"
                    >
                      Missions
                    </Link>{' '}
                    page
                  </>
                )}
                .
              </HostOnly>
            </Notice>
          ) : (
            <p className="text-text-theme-secondary text-xs">
              {doctors.length === 0
                ? noDoctor
                : recovering
                  ? treating
                    ? `Treated by ${treating.pilotName}.`
                    : noBed
                  : 'Surgery removes the injury, helps with an implant, or fails.'}
            </p>
          )}
        </div>
      )}
      <Notice>{error}</Notice>
    </div>
  );
}

/** People on duty who still have a permanent injury. */
export function PermanentInjuries(): React.ReactElement | null {
  const entries = useCampaignRosterStore((state) => state.pilots);
  const people = entries.filter(
    (entry) => isRosterPilotDeployable(entry) && lasting(entry),
  );
  if (people.length === 0) return null;
  return (
    <CampaignPanel title="Permanent Injuries" data-testid="permanent-injuries">
      <ul className="space-y-2">
        {people.map((entry) => (
          <CampaignRow key={entry.pilotId} title={entry.pilotName}>
            <PatientCare pilotId={entry.pilotId} />
          </CampaignRow>
        ))}
      </ul>
    </CampaignPanel>
  );
}
