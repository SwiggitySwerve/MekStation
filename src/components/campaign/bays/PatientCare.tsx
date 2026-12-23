/** One patient's injuries, their doctor and surgery. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { Button, Card } from '@/components/ui';
import {
  assignDoctors,
  surgeryRefusal,
  workingDoctors,
} from '@/lib/campaign/medical/doctorCapacity';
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

function injuryState(injury: IInjury): string {
  if (injury.surgeryOrdered) return 'surgery ordered for the next day';
  if (injury.hasProsthetic) return 'permanent, an implant makes up for it';
  if (injury.permanent) return 'permanent';
  return `${injury.daysToHeal} ${injury.daysToHeal === 1 ? 'day' : 'days'} of rest`;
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
  const pilots = buildPilotLookup(usePilotSelector((state) => state.pilots));
  const [error, setError] = useState<string>();

  const patient = entries.find((entry) => entry.pilotId === pilotId);
  if (!patient || !campaign) return null;
  const recovering = isRosterPilotRecovering(patient);
  const alive = recovering || isRosterPilotDeployable(patient);
  const doctors = workingDoctors(entries).filter(
    (doctor) => doctor.pilotId !== pilotId,
  );
  const treating = assignDoctors(entries, pilots, campaign.options).get(
    pilotId,
  );
  const report = ({ reason }: { readonly reason?: string }) => setError(reason);

  return (
    <div className="mt-3 space-y-3" data-testid={`patient-care-${pilotId}`}>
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
                  {injury.type} ({injury.location.toLowerCase()}):{' '}
                  {injuryState(injury)}
                </span>
                {alive && injury.permanent && !injury.hasProsthetic && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!injury.surgeryOrdered && !!refusal}
                    title={refusal}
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
                    {injury.surgeryOrdered ? 'Cancel Surgery' : 'Order Surgery'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {alive && (recovering || lasting(patient)) && (
        <div className="space-y-1">
          <label className="text-text-theme-secondary flex flex-wrap items-center gap-2 text-sm">
            Doctor
            <select
              className="bg-surface-raised border-border-theme text-text-theme-primary min-h-11 max-w-full rounded border px-2 text-sm"
              value={patient.assignedDoctorId ?? ''}
              onChange={({ target }) =>
                report(chooseDoctor(pilotId, target.value || undefined))
              }
            >
              <option value="">Automatic</option>
              {doctors.map((doctor) => (
                <option key={doctor.pilotId} value={doctor.pilotId}>
                  {doctor.pilotName} (Medicine{' '}
                  {medicineTarget(doctor, pilots.get(doctor.pilotId) ?? null)}+)
                </option>
              ))}
            </select>
          </label>
          <p className="text-text-theme-secondary text-xs">
            {doctors.length === 0
              ? 'No doctor is fit to work, so only rest helps.'
              : recovering
                ? treating
                  ? `Treated by ${treating.pilotName}.`
                  : 'Every doctor has as many patients as they can treat.'
                : 'Surgery removes the injury, helps with an implant, or fails.'}
          </p>
        </div>
      )}
      {error && (
        <p className="text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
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
    <section className="space-y-3" data-testid="permanent-injuries">
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Permanent Injuries
      </h2>
      {people.map((entry) => (
        <Card key={entry.pilotId} className="p-4">
          <h3 className="text-text-theme-primary text-base font-semibold">
            {entry.pilotName}
          </h3>
          <PatientCare pilotId={entry.pilotId} />
        </Card>
      ))}
    </section>
  );
}
