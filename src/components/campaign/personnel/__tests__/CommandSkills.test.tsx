/**
 * Raising Leadership over the real campaign, roster and pilot stores, with
 * the real pilot routes and SQLite behind them (campaignDayWorld).
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { skipPauses } from '@/__tests__/integration/storeApi.test-helpers';
import { getPilotRepository } from '@/services/pilots';
import {
  drain,
  serverPilot,
  vaultPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import {
  buildBattleWorld,
  resetDayWorld,
} from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import { trainCommandSkill } from '@/stores/campaign/campaignPersonnelActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { CommandSkills } from '../CommandSkills';

beforeEach(resetDayWorld);
afterEach(() => {
  jest.restoreAllMocks();
  resetDayWorld();
});

const rosterEntry = (pilotId: string) =>
  useCampaignRosterStore
    .getState()
    .pilots.find((entry) => entry.pilotId === pilotId)!;

const raise = (name: string) => screen.getByRole('button', { name });
const level = () => screen.getByTestId('leadership-level');
const leadershipButton = () =>
  screen.queryByRole('button', { name: /Leadership/ });

async function openWorld() {
  const world = await buildBattleWorld('single');
  await act(async () => {
    const loading = usePilotStore.getState().loadPilots();
    await drain(world.held);
    await loading;
  });
  return world;
}

/** A technician with `xp` to spend and no pilot record. */
function addTechnician(xp: number): string {
  const [first] = useCampaignRosterStore.getState().pilots;
  useCampaignRosterStore.getState().addPilot({
    ...first,
    pilotId: 'tech-1',
    pilotName: 'Tess Tech',
    primaryRole: CampaignPersonnelRole.TECH,
    assignedUnitId: undefined,
    xp,
  });
  return 'tech-1';
}

it('spends a pilot record’s experience for the next level', async () => {
  const world = await openWorld();
  getPilotRepository().addXp(world.pilotId, 100);
  await act(async () => {
    const loading = usePilotStore.getState().loadPilots();
    await drain(world.held);
    await loading;
  });
  const before = serverPilot(world.pilotId)!.career!.xp;
  render(<CommandSkills pilotId={world.pilotId} />);
  expect(level()).toHaveTextContent('0');

  world.held.length = 0;
  fireEvent.click(raise('Raise Leadership to 1 (30 XP)'));
  await act(() => drain(world.held));

  // The answer carries the pilot; the list is not loaded again.
  expect(world.held.map(({ path }) => path)).toEqual([
    `/api/pilots/${world.pilotId}/train-command-skill`,
  ]);
  expect(level()).toHaveTextContent('1');
  expect(rosterEntry(world.pilotId).leadership).toBe(1);
  expect(serverPilot(world.pilotId)!.career!.xp).toBe(before - 30);
  expect(vaultPilot(world.pilotId)!.career!.xp).toBe(before - 30);
  expect(raise('Raise Leadership to 2 (20 XP)')).toBeVisible();
});

it('gives the level when the record was charged but the answer was lost', async () => {
  skipPauses();
  const world = await openWorld();
  getPilotRepository().addXp(world.pilotId, 100);
  await act(async () => {
    const loading = usePilotStore.getState().loadPilots();
    await drain(world.held);
    await loading;
  });
  const before = serverPilot(world.pilotId)!.career!.xp;
  const fetchMock = jest.mocked(global.fetch);
  const send = fetchMock.getMockImplementation()!;
  let lost = false;
  fetchMock.mockImplementation(async (url, init) => {
    const answer = await send(url, init);
    if (!lost && String(url).endsWith('/train-command-skill')) {
      lost = true;
      throw new TypeError('Failed to fetch');
    }
    return answer;
  });

  let result: Awaited<ReturnType<typeof trainCommandSkill>> | undefined;
  await act(async () => {
    void trainCommandSkill(world.pilotId, 'leadership').then(
      (given) => (result = given),
    );
    while (!result) await drain(world.held);
  });

  expect(result).toEqual({ applied: true });
  expect(rosterEntry(world.pilotId).leadership).toBe(1);
  expect(serverPilot(world.pilotId)!.career!.xp).toBe(before - 30);
});

it('changes nothing when the record has too little experience', async () => {
  const world = await openWorld();
  const before = serverPilot(world.pilotId)!.career!.xp;
  expect(before).toBeLessThan(30);

  let answer: Awaited<ReturnType<typeof trainCommandSkill>> | undefined;
  await act(async () => {
    const asked = trainCommandSkill(world.pilotId, 'leadership');
    await drain(world.held);
    answer = await asked;
  });

  expect(answer).toMatchObject({ applied: false });
  expect(rosterEntry(world.pilotId).leadership).toBeUndefined();
  expect(serverPilot(world.pilotId)!.career!.xp).toBe(before);
});

it('spends roster experience for staff, at the campaign’s XP price', async () => {
  const world = await openWorld();
  const { campaign } = world.store.getState();
  world.store.getState().updateCampaign({
    options: { ...campaign!.options, xpCostMultiplier: 0.5 },
  });
  const id = addTechnician(20);
  render(<CommandSkills pilotId={id} />);

  fireEvent.click(raise('Raise Leadership to 1 (15 XP)'));
  await act(() => drain(world.held));

  expect(rosterEntry(id)).toMatchObject({ leadership: 1, xp: 5 });
  expect(raise('Raise Leadership to 2 (10 XP)')).toBeDisabled();
});

it.each([
  ['strategy', 'Strategy'],
  ['tactics', 'Tactics'],
] as const)(
  'raises %s apart from Leadership, by its own record request',
  async (skill, name) => {
    const world = await openWorld();
    getPilotRepository().addXp(world.pilotId, 100);
    await act(async () => {
      const loading = usePilotStore.getState().loadPilots();
      await drain(world.held);
      await loading;
    });
    const before = serverPilot(world.pilotId)!.career!.xp;
    render(<CommandSkills pilotId={world.pilotId} />);

    fireEvent.click(raise(`Raise ${name} to 1 (30 XP)`));
    await act(() => drain(world.held));

    expect(screen.getByTestId(`${skill}-level`)).toHaveTextContent('1');
    expect(level()).toHaveTextContent('0');
    expect(rosterEntry(world.pilotId)).toMatchObject({ [skill]: 1 });
    expect(rosterEntry(world.pilotId).leadership).toBeUndefined();
    expect(serverPilot(world.pilotId)!.career!.xp).toBe(before - 30);
  },
);

it('stops at level 10', async () => {
  await openWorld();
  const id = addTechnician(500);
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(new Map([[id, { leadership: 10 }]]));
  render(<CommandSkills pilotId={id} />);

  expect(level()).toHaveTextContent('10');
  expect(leadershipButton()).toBeNull();
});

it('shows a co-op guest the level and no way to raise it', async () => {
  const world = await openWorld();
  const id = addTechnician(100);
  world.store.getState().updateCampaign({
    coopSession: createGuestCoopSession('match', 'ABCDEF'),
  });
  render(<CommandSkills pilotId={id} />);

  expect(level()).toHaveTextContent('0');
  expect(leadershipButton()).toBeNull();
  await act(async () => {
    expect((await trainCommandSkill(id, 'leadership')).applied).toBe(false);
  });
  expect(rosterEntry(id).xp).toBe(100);
});
