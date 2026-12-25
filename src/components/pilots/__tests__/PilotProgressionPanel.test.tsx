/**
 * The Progression panel holds experience and skill upgrades only; abilities
 * belong to the screen around it. An upgrade out of reach says what is missing.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IPilot } from '@/types/pilot';

import { ToastProvider } from '@/components/shared/Toast';
import { trainForMoney } from '@/stores/campaign/campaignTrainingActions';
import { usePilotStore } from '@/stores/usePilotStore';
import { PilotStatus, PilotType } from '@/types/pilot';

import { PilotProgressionPanel } from '../PilotProgressionPanel';

/** Gunnery 4 costs 200 XP and Piloting 5 costs 75 XP outside a campaign. */
jest.mock('@/stores/campaign/campaignTrainingActions', () => ({
  trainForMoney: jest.fn(),
}));

const pilot = (xp: number): IPilot => ({
  id: 'progression-pilot',
  name: 'Progression Pilot',
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  career: {
    missionsCompleted: 0,
    victories: 0,
    defeats: 0,
    draws: 0,
    totalKills: 0,
    xp,
    totalXpEarned: xp,
    rank: 'MechWarrior',
  },
  createdAt: '3025-01-01T00:00:00Z',
  updatedAt: '3025-01-01T00:00:00Z',
});

const renderPanel = (xp: number) =>
  render(
    <ToastProvider>
      <PilotProgressionPanel pilot={pilot(xp)} />
    </ToastProvider>,
  );

it('does not repeat the abilities editor', () => {
  renderPanel(0);

  expect(screen.queryByTestId('add-ability-btn')).not.toBeInTheDocument();
});

it('says how much XP each upgrade is short of', () => {
  renderPanel(35);

  const [gunnery, piloting] = screen.getAllByRole('button', {
    name: 'Upgrade',
  });
  expect(gunnery).toBeDisabled();
  expect(gunnery).toHaveAccessibleDescription(/Need 165 more XP/);
  expect(piloting).toBeDisabled();
  expect(piloting).toHaveAccessibleDescription(/Need 40 more XP/);
});

const paidTraining = (funds: number) =>
  render(
    <ToastProvider>
      <PilotProgressionPanel
        pilot={pilot(500)}
        campaignTerms={{ trainingCostsMoney: true, funds }}
      />
    </ToastProvider>,
  );

it('shows the C-bill price beside the XP price, and the rule', () => {
  paidTraining(10_000_000);

  expect(
    screen.getByText(
      'As in MekHQ, each step costs the XP price of the level it reaches.',
    ),
  ).toBeInTheDocument();

  const [gunnery] = screen.getAllByRole('button', { name: 'Upgrade' });
  expect(gunnery).toBeEnabled();
  expect(gunnery).toHaveAccessibleDescription(
    /XP .*Training costs .*2,000,000/,
  );
});

it('refuses an upgrade the campaign cannot pay for, in words', () => {
  paidTraining(1_500_000);

  const [gunnery] = screen.getAllByRole('button', { name: 'Upgrade' });
  expect(gunnery).toBeDisabled();
  expect(gunnery).toHaveAccessibleDescription(
    /Training costs .*2,000,000.* and the campaign has .*1,500,000/,
  );
});

it('pays for a priced step in one save and shows why it was refused', async () => {
  global.fetch = jest.fn();
  const refreshPilot = jest.fn(async () => {});
  usePilotStore.setState({ refreshPilot, error: null });
  jest
    .mocked(trainForMoney)
    .mockResolvedValueOnce({ applied: false, reason: 'Look again.' })
    .mockResolvedValueOnce({ applied: true });
  paidTraining(10_000_000);
  const upgrade = () =>
    act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Upgrade' })[0]!);
    });

  await upgrade();
  expect(screen.getByText('Look again.')).toBeInTheDocument();
  expect(refreshPilot).not.toHaveBeenCalled();

  await upgrade();
  expect(screen.queryByText('Look again.')).not.toBeInTheDocument();
  expect(refreshPilot.mock.calls).toEqual([['progression-pilot']]);
  expect(trainForMoney).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'progression-pilot' }),
    'gunnery',
  );
  // The experience is taken by the save, not by the upgrade route.
  expect(global.fetch).not.toHaveBeenCalled();
});
