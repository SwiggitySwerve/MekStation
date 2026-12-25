/** Choosing a doctor and ordering surgery over the live campaign roster. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { PatientCare, PermanentInjuries } from '../PatientCare';

const roster = () => useCampaignRosterStore.getState();
const person = (id: string) =>
  roster().pilots.find(({ pilotId }) => pilotId === id)!;

function addPerson(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
) {
  roster().addPilot({
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01T00:00:00Z'),
    ...overrides,
  });
}

const injury = {
  id: 'arm',
  type: 'Broken Arm',
  location: 'Left Arm',
  severity: 1,
  daysToHeal: 7,
  permanent: false,
  acquired: new Date('3025-01-01T00:00:00Z'),
};

const doctor = (experienceLevel: MarketExperienceLevel) => ({
  primaryRole: CampaignPersonnelRole.DOCTOR,
  experienceLevel,
});

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Care', 'mercenary');
  roster().initRoster(campaignStore().getState().campaign!.id);
});

describe('patient care', () => {
  it('shows Body and the Surgery number only under Alternate Medical', () => {
    addPerson('Ann', {
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 7,
      injuries: [injury],
      body: 7,
    });
    addPerson('Bo', doctor(MarketExperienceLevel.ELITE));
    const { rerender } = render(<PatientCare pilotId="Ann" />);

    act(() => {
      changeCampaignOption('medicalSystem', MedicalSystem.ALTERNATE);
    });
    rerender(<PatientCare pilotId="Ann" />);
    // Bo treats Ann, so Ann's own Body does not matter.
    expect(screen.queryByText(/^Body/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Doctor')).toHaveTextContent(
      'Bo (Surgery 6+)',
    );
    expect(screen.getByText(/final check in 7 days/)).toBeVisible();
  });

  it('shows the Body score an untreated patient rolls with', () => {
    addPerson('Ann', {
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 7,
      injuries: [injury],
      body: 7,
    });
    changeCampaignOption('medicalSystem', MedicalSystem.ALTERNATE);
    render(<PatientCare pilotId="Ann" />);
    expect(screen.getByText(/^Body 7\b/)).toBeVisible();
  });

  it('shows who treats a patient and lets the player choose another doctor', () => {
    addPerson('Ann', {
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 7,
      injuries: [injury],
    });
    addPerson('Bo', doctor(MarketExperienceLevel.ELITE));
    addPerson('Cy', doctor(MarketExperienceLevel.GREEN));
    render(<PatientCare pilotId="Ann" />);

    expect(screen.getByText(/broken arm \(left arm\): 7 days/i)).toBeVisible();
    expect(screen.getByText('Treated by Bo.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Doctor'), {
      target: { value: 'Cy' },
    });
    expect(screen.getByText('Treated by Cy.')).toBeVisible();
    expect(screen.getByLabelText('Doctor')).toHaveDisplayValue(
      'Cy (Medicine 10+)',
    );
    expect(person('Ann').assignedDoctorId).toBe('Cy');
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('shows days to heal and the odds of a doctor under Advanced', () => {
    const { options } = campaignStore().getState().campaign!;
    campaignStore()
      .getState()
      .updateCampaign({
        options: { ...options, medicalSystem: MedicalSystem.ADVANCED },
      });
    addPerson('Ann', {
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 30,
      injuries: [{ ...injury, daysToHeal: 30 }],
    });
    addPerson('Bo', doctor(MarketExperienceLevel.ELITE));
    render(<PatientCare pilotId="Ann" />);

    expect(
      screen.getByText(/broken arm \(left arm\): 30 days to heal/i),
    ).toBeVisible();
    expect(screen.queryByText(/of rest/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Bo (Mistake 6%, Quicker 20%)' }),
    ).toBeInTheDocument();
  });

  it('orders and cancels surgery for someone back on duty', () => {
    addPerson('Ann', {
      injuries: [{ ...injury, permanent: true, daysToHeal: 0 }],
    });
    render(<PermanentInjuries />);
    expect(
      screen.getByRole('button', { name: 'Order Surgery' }),
    ).toBeDisabled();

    act(() => addPerson('Bo', doctor(MarketExperienceLevel.REGULAR)));
    fireEvent.click(screen.getByRole('button', { name: 'Order Surgery' }));
    expect(person('Ann').injuries?.[0].surgeryOrdered).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Surgery' }));
    expect(person('Ann').injuries?.[0].surgeryOrdered).toBe(false);
  });

  it('offers a co-op guest no surgery and no doctor, only who can choose', () => {
    addPerson('Ann', {
      injuries: [{ ...injury, permanent: true, daysToHeal: 0 }],
    });
    addPerson('Bo', doctor(MarketExperienceLevel.REGULAR));
    campaignStore()
      .getState()
      .updateCampaign({
        coopSession: createGuestCoopSession('match', 'ABCDEF'),
      });
    render(<PermanentInjuries />);
    expect(
      screen.getByText('Only the host can choose the doctor.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
