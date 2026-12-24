/**
 * The Progression panel holds experience and skill upgrades only; abilities
 * belong to the screen around it. An upgrade out of reach says what is missing.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IPilot } from '@/types/pilot';

import { ToastProvider } from '@/components/shared/Toast';
import { PilotStatus, PilotType } from '@/types/pilot';

import { PilotProgressionPanel } from '../PilotProgressionPanel';

/** Gunnery 4 costs 200 XP and Piloting 5 costs 75 XP outside a campaign. */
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
    killRecords: [],
    missionHistory: [],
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
