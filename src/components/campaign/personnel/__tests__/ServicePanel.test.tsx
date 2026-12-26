/** Changing someone's rank in the side panel, over the live campaign roster. */
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  isDoctor,
  medicineTarget,
} from '@/lib/campaign/personnel/supportSkills';
import { calculateTotalMonthlySalary } from '@/lib/finances/salaryService';
import {
  chooseSecondJob,
  trainStaff,
} from '@/stores/campaign/campaignPersonnelActions';
import { changeRank } from '@/stores/campaign/campaignRankActions';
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

import { PersonnelSidePanel } from '../PersonnelSidePanel';

const roster = () => useCampaignRosterStore.getState();
const person = (id: string) =>
  roster().pilots.find(({ pilotId }) => pilotId === id)!;
const campaign = () => campaignStore().getState().campaign!;
const salary = (id: string) =>
  calculateTotalMonthlySalary(roster().pilots, new Map(), {
    ...campaign().options,
    payForSalaries: true,
  }).entries.get(id)!.amount;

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
    hireDate: new Date('3024-01-01T00:00:00Z'),
    ...overrides,
  });
}

function openService(pilotId: string) {
  render(<PersonnelSidePanel pilotId={pilotId} isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Service' }));
}

const choose = (rank: string) => {
  const select = screen.getByLabelText<HTMLSelectElement>('Rank');
  const option = Array.from(select.options).find(
    ({ text }) => text.replace(' (Officer)', '') === rank,
  )!;
  fireEvent.change(select, { target: { value: option.value } });
};

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Ranks', 'mercenary');
  roster().initRoster(campaign().id);
});

describe('service record', () => {
  it.each([
    ['Ann', CampaignPersonnelRole.PILOT, 'Private'],
    ['Bo', CampaignPersonnelRole.DOCTOR, 'Orderly'],
  ])('promotes and demotes %s, and pays by rank', (id, role, first) => {
    addPerson(id, {
      primaryRole: role,
      experienceLevel: MarketExperienceLevel.VETERAN,
    });
    openService(id);
    expect(screen.getByRole('heading', { name: id })).toBeVisible();
    const before = salary(id);

    choose('Lieutenant');
    expect(screen.getByLabelText('Rank')).toHaveDisplayValue(
      'Lieutenant (Officer)',
    );
    expect(person(id).rankIndex).toBe(31);
    expect(person(id).lastPromotionDate).toEqual(campaign().currentDate);
    expect(screen.getByTestId('time-in-rank')).toHaveTextContent('0 days');
    expect(salary(id)).toBeCloseTo(before * 1.4);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);

    const promoted = person(id).lastPromotionDate;
    choose(first);
    expect(person(id).rankIndex).toBe(1);
    expect(person(id).lastPromotionDate).toBe(promoted);
    expect(salary(id)).toBeCloseTo(before);
  });

  it('refuses the same rank, a rank without a name and the dead', () => {
    addPerson('Ann');
    addPerson('Bo', { status: CampaignPilotStatus.KIA });
    expect(changeRank('Ann', 0).applied).toBe(false);
    expect(changeRank('Ann', 2).applied).toBe(false);
    expect(changeRank('Bo', 1).applied).toBe(false);
    expect(person('Ann').rankIndex).toBe(0);
    expect(person('Bo').rankIndex).toBe(0);
  });

  it('pays a second job and lets that person treat patients', () => {
    addPerson('Ann');
    openService('Ann');
    const before = salary('Ann');
    const jobs = screen.getByLabelText<HTMLSelectElement>('Second Job');
    expect(Array.from(jobs.options).map(({ text }) => text)).toEqual([
      'None',
      'Doctor',
      'Admin (HR)',
    ]);
    fireEvent.change(jobs, { target: { value: 'Doctor' } });
    expect(isDoctor(person('Ann'))).toBe(true);
    expect(medicineTarget(person('Ann'), null)).toBe(
      medicineTarget(
        {
          ...person('Ann'),
          primaryRole: CampaignPersonnelRole.DOCTOR,
          experienceLevel: MarketExperienceLevel.GREEN,
        },
        null,
      ),
    );
    expect(salary('Ann')).toBeGreaterThan(before);
    fireEvent.change(jobs, { target: { value: '' } });
    expect(salary('Ann')).toBe(before);
  });

  it('does not offer a doctor a second job as a doctor', () => {
    addPerson('Bo', { primaryRole: CampaignPersonnelRole.DOCTOR });
    openService('Bo');
    const jobs = screen.getByLabelText<HTMLSelectElement>('Second Job');
    expect(Array.from(jobs.options).map(({ text }) => text)).toEqual([
      'None',
      'Admin (HR)',
    ]);
    expect(chooseSecondJob('Bo', CampaignPersonnelRole.DOCTOR).applied).toBe(
      false,
    );
  });

  it('trains staff with their experience, one level at a time', () => {
    addPerson('Bo', {
      primaryRole: CampaignPersonnelRole.DOCTOR,
      experienceLevel: MarketExperienceLevel.GREEN,
      xp: 23,
    });
    openService('Bo');
    expect(screen.getByText(/As in MekHQ/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Train to Regular (20 XP)' }),
    );
    expect(person('Bo')).toMatchObject({ experienceLevel: 'regular', xp: 3 });
    expect(
      screen.getByRole('button', { name: /^Train to Veteran/ }),
    ).toBeDisabled();
    expect(trainStaff('Bo').applied).toBe(false);
    expect(person('Bo').xp).toBe(3);
  });

  it("lets a co-op guest read but not change the host's ranks", () => {
    addPerson('Ann', { rankIndex: 5 });
    const { options } = campaign();
    campaignStore()
      .getState()
      .updateCampaign({ options: { ...options, useToughness: true } });
    openService('Ann');
    expect(screen.getByText('Toughness')).toBeVisible();
    cleanup();
    campaignStore()
      .getState()
      .updateCampaign({
        coopSession: createGuestCoopSession('match', 'ABCDEF'),
      });
    openService('Ann');
    expect(screen.getByLabelText('Rank')).toHaveDisplayValue('Sergeant');
    expect(screen.getByLabelText('Rank')).toBeDisabled();
    // Through the home door a guest gets no seed, so the score would be wrong.
    expect(screen.queryByText('Toughness')).toBeNull();
    expect(changeRank('Ann', 31)).toMatchObject({ applied: false });
    expect(person('Ann').rankIndex).toBe(5);
  });
});
