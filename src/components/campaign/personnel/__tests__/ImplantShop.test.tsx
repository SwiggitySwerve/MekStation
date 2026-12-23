/**
 * Buying an implant over the real campaign, roster and pilot stores, with the
 * real pilot routes and SQLite behind them (campaignDayWorld).
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  answer,
  drain,
  flush,
  serve,
  serverPilot,
  vaultPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import {
  buildBattleWorld,
  resetDayWorld,
} from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import { buyImplant } from '@/stores/campaign/campaignImplantActions';
import {
  resetCampaignPilotRecordsForTests,
  syncCampaignPilotRecords,
} from '@/stores/campaign/campaignPilotRecords';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';

import { ImplantShop } from '../ImplantShop';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeEach(resetDayWorld);
afterEach(resetDayWorld);

async function openShop(funds: number) {
  const world = await buildBattleWorld('single');
  world.store.getState().updateCampaign({
    finances: { transactions: [], balance: new Money(funds) },
  });
  render(<ImplantShop pilotId={world.pilotId} />);
  await act(() => drain(world.held));
  const finances = () => world.store.getState().campaign!.finances;
  const row = () => within(screen.getByTestId('implant-comm_implant'));
  return { ...world, finances, row };
}

const bought = (pilotId: string) =>
  useCampaignRosterStore
    .getState()
    .pilots.find((entry) => entry.pilotId === pilotId)?.implants;

const implantsOn = (
  pilot: { abilities: readonly { abilityId: string }[] } | null | undefined,
) => pilot?.abilities.filter((a) => a.abilityId === 'comm_implant').length;

it('takes the price once and gives the pilot the implant once', async () => {
  const { held, pilotId, finances, row } = await openShop(100_000);
  expect(row().getByText('8,000 C-bills')).toBeVisible();

  fireEvent.click(row().getByRole('button', { name: 'Buy' }));
  await act(() => drain(held));

  expect(row().getByText('Owned')).toBeVisible();
  expect(row().queryByRole('button')).toBeNull();
  expect(implantsOn(serverPilot(pilotId))).toBe(1);
  expect(implantsOn(vaultPilot(pilotId))).toBe(1);

  act(() => {
    expect(buyImplant(pilotId, 'comm_implant').applied).toBe(false);
  });
  resetCampaignPilotRecordsForTests();
  const again = syncCampaignPilotRecords();
  await act(() => drain(held));
  expect(await again).toBe(true);

  expect(finances().balance.amount).toBe(92_000);
  expect(finances().transactions.map((t) => t.id)).toEqual([
    `tx-implant-${pilotId}-comm_implant`,
  ]);
  expect(bought(pilotId)).toEqual(['comm_implant']);
  expect(implantsOn(serverPilot(pilotId))).toBe(1);
  expect(implantsOn(vaultPilot(pilotId))).toBe(1);
});

it('shows the implant after an answer was lost on the way back', async () => {
  const { held, pilotId, row } = await openShop(100_000);

  fireEvent.click(row().getByRole('button', { name: 'Buy' }));
  await act(async () => {
    await flush();
    const lost = held.find((request) => !request.done)!;
    await serve(lost);
    lost.done = true;
    lost.fail(new Error('offline'));
    await flush();
  });
  expect(implantsOn(vaultPilot(pilotId))).toBe(0);

  const retry = syncCampaignPilotRecords();
  await act(async () => {
    await flush();
    await answer(held.find((request) => !request.done)!);
  });
  expect(await retry).toBe(true);

  expect(implantsOn(serverPilot(pilotId))).toBe(1);
  expect(implantsOn(vaultPilot(pilotId))).toBe(1);
});

it('refuses without enough money', async () => {
  const { held, pilotId, finances, row } = await openShop(7_999);
  expect(row().getByRole('button', { name: 'Buy' })).toBeDisabled();
  expect(
    row().getByText('This costs 8,000 C-bills and the campaign has 7,999.'),
  ).toBeVisible();

  act(() => {
    expect(buyImplant(pilotId, 'comm_implant').applied).toBe(false);
  });
  await act(() => drain(held));

  expect(finances().balance.amount).toBe(7_999);
  expect(bought(pilotId)).toBeUndefined();
  expect(implantsOn(serverPilot(pilotId))).toBe(0);
});

it('refuses a co-op guest', async () => {
  const { store, pilotId, finances, row } = await openShop(100_000);
  act(() => {
    store.getState().updateCampaign({
      coopSession: createGuestCoopSession('match', 'ABCDEF'),
    });
  });

  expect(row().getByRole('button', { name: 'Buy' })).toBeDisabled();
  act(() => {
    expect(buyImplant(pilotId, 'comm_implant').reason).toMatch(/host/);
  });
  expect(finances().balance.amount).toBe(100_000);
});
