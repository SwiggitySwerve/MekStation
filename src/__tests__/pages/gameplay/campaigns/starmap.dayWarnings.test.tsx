/**
 * A journey asks first when a contract battle's last day falls within the
 * days it takes, and leaves at once when nothing does. A closed system is
 * not offered, and the system the company is in is no journey to preview.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { createDefaultStanding } from '@/lib/campaign/factionStanding/standingService';
import CampaignStarmapPage from '@/pages/gameplay/campaigns/[id]/starmap';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';

jest.mock('@/components/campaign/StarmapDisplay', () => ({
  StarmapDisplay: () => null,
}));

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return {
      campaign: store.getState().campaign,
      store,
      isClient: true,
      isLoadingCampaign: false,
    };
  },
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const travelToSystem = jest.fn(() => true);

function show(dueOn?: string, regardWithKurita = 0): void {
  const campaign = {
    ...createCampaign('Gray Dawn', 'mercenary'),
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
  } as ICampaignWithCommand;
  const contract = {
    ...createContract({
      id: 'c',
      name: 'Border Raid',
      employerId: 'Davion',
      // Not Kurita: a contract's sides open their own systems.
      targetId: 'Liao',
      status: MissionStatus.ACTIVE,
      endDate: '3025-12-31T00:00:00.000Z',
    }),
    battles: dueOn ? [{ id: 'b', dueOn, offeredOn: '3025-01-01' }] : [],
  };
  act(() => {
    useCampaignStore().setState({
      campaign: {
        ...campaign,
        finances: { ...campaign.finances, balance: new Money(50_000_000) },
        missions: new Map([['c', contract]]),
        factionStandings: {
          Kurita: {
            ...createDefaultStanding('Kurita'),
            regard: regardWithKurita,
          },
        },
      } as ICampaignWithCommand,
      travelToSystem,
    });
  });
  render(<CampaignStarmapPage />);
}

afterEach(() => {
  resetCampaignStore();
  travelToSystem.mockClear();
});

async function approveTravel(): Promise<void> {
  const search = await screen.findByRole('combobox', { name: 'Destination' });
  await userEvent.clear(search);
  await userEvent.type(search, 'luthien{Enter}');
  await userEvent.click(screen.getByTestId('starmap-travel-btn'));
}

it('leaves at once with nothing to warn about', async () => {
  show();
  await approveTravel();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(travelToSystem).toHaveBeenCalledTimes(1);
});

it('counts the days of the journey and travels only when confirmed', async () => {
  // Several days after today, so one day's advance would not reach it.
  show('3025-01-08');
  await approveTravel();
  expect(screen.getByRole('dialog')).toHaveTextContent('Border Raid');
  expect(travelToSystem).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Advance Anyway' }));
  expect(travelToSystem).toHaveBeenCalledTimes(1);
});

it('says why a system is closed and does not offer the jump', async () => {
  show(undefined, -50);
  await approveTravel();
  expect(screen.getByTestId('starmap-travel-action-reason')).toHaveTextContent(
    'Luthien is closed to the company: it is held by Draconis Combine, where the company is outlawed.',
  );
  expect(screen.getByTestId('starmap-travel-btn')).toBeDisabled();
  expect(travelToSystem).not.toHaveBeenCalled();
});

it('opens on the current system without asking for a journey to it', async () => {
  enableDiagnosticCapture();
  try {
    show();
    expect(await screen.findByTestId('starmap-route-status')).toHaveTextContent(
      'at destination',
    );
    expect(screen.getByTestId('starmap-arrival-date')).toHaveTextContent(
      '3025-01-02 (now)',
    );
    expect(
      screen.getByTestId('starmap-travel-action-reason'),
    ).toHaveTextContent(
      'Terra is already the campaign location. Choose another system to plan a journey.',
    );
    expect(screen.getByTestId('starmap-travel-btn')).toBeDisabled();
    expect(getCapturedDiagnostics().map(({ event }) => event)).not.toContain(
      'command_preview_rejected',
    );
  } finally {
    disableDiagnosticCapture(true);
  }
});
