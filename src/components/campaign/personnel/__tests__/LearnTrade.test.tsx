/**
 * Learning a trade over the real campaign, roster and pilot stores, with the
 * real pilot routes and SQLite behind them (campaignDayWorld).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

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
import {
  chooseSecondJob,
  keepLaterTrades,
  learnTrade,
  trainCommandSkill,
} from '@/stores/campaign/campaignPersonnelActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import { ServicePanel } from '../ServicePanel';

beforeEach(resetDayWorld);
afterEach(resetDayWorld);

const rosterEntry = (pilotId: string) =>
  useCampaignRosterStore
    .getState()
    .pilots.find((entry) => entry.pilotId === pilotId)!;

async function openWorld(xp: number) {
  const world = await buildBattleWorld('single');
  getPilotRepository().addXp(world.pilotId, xp);
  await act(async () => {
    const loading = usePilotStore.getState().loadPilots();
    await drain(world.held);
    await loading;
  });
  return world;
}

it('spends the record’s experience and makes the trade the second job', async () => {
  const world = await openWorld(500);
  const before = serverPilot(world.pilotId)!.career!.xp;
  render(<ServicePanel pilotId={world.pilotId} />);
  const list = screen.getByLabelText<HTMLSelectElement>('New Trade');
  const option = Array.from(list.options).find(
    ({ value }) => value === Role.VEHICLE_DRIVER,
  )!;
  const price = Number(/\((\d+) XP\)/.exec(option.text)![1]);
  fireEvent.change(list, { target: { value: Role.VEHICLE_DRIVER } });
  world.held.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Learn Trade' }));
  await act(() => drain(world.held));

  // The answer carries the pilot; the list is not loaded again.
  expect(world.held.map(({ path }) => path)).toEqual([
    `/api/pilots/${world.pilotId}/learn-trade`,
  ]);
  expect(vaultPilot(world.pilotId)!.career!.xp).toBe(before - price);

  expect(rosterEntry(world.pilotId)).toMatchObject({
    secondaryRole: Role.VEHICLE_DRIVER,
    trades: [Role.VEHICLE_DRIVER],
  });
  expect(serverPilot(world.pilotId)!.career!.xp).toBe(before - price);
  expect(screen.getByLabelText<HTMLSelectElement>('Second Job').value).toBe(
    Role.VEHICLE_DRIVER,
  );
});

it('starts a trade at 8, trains it alone, and keeps it when the first trade improves', async () => {
  const world = await openWorld(2000);
  world.store.getState().updateCampaign({
    options: {
      ...world.store.getState().campaign!.options,
      useTradeSkills: true,
    },
  });
  const { gunnery, piloting } = serverPilot(world.pilotId)!.skills;
  const xp = () => serverPilot(world.pilotId)!.career!.xp;
  const start = xp();
  render(<ServicePanel pilotId={world.pilotId} />);
  expect(screen.queryByTestId('trade-skills')).toBeNull();
  await act(async () => {
    const learned = learnTrade(world.pilotId, Role.VEHICLE_DRIVER);
    await drain(world.held);
    await learned;
  });
  expect(start - xp()).toBe(40);
  expect(rosterEntry(world.pilotId).tradeSkills).toEqual({
    'Gunnery/Vehicle': 8,
    'Piloting/Ground': 8,
  });

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Train Gunnery as Vehicle Driver (10 XP)',
    }),
  );
  await act(() => drain(world.held));
  expect(start - xp()).toBe(50);
  expect(rosterEntry(world.pilotId).tradeSkills).toEqual({
    'Gunnery/Vehicle': 7,
    'Piloting/Ground': 8,
  });
  // The pilot record is untouched.
  expect(serverPilot(world.pilotId)!.skills).toEqual({ gunnery, piloting });
  expect(screen.getByTestId('trade-skills').textContent).toContain(
    'Gunnery 7 · Piloting 8',
  );

  // A trade from before the option has no value of its own yet.
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(new Map([[world.pilotId, { tradeSkills: undefined }]]));
  await act(async () => {
    const kept = keepLaterTrades(vaultPilot(world.pilotId)!, 'gunnery');
    await drain(world.held);
    expect(await kept).toBeUndefined();
  });
  expect(rosterEntry(world.pilotId).tradeSkills).toEqual({
    'Gunnery/Vehicle': gunnery,
  });
});

it('sends nothing for a co-op guest, who cannot pay for either', async () => {
  const world = await openWorld(500);
  world.store.getState().updateCampaign({
    coopSession: createGuestCoopSession('match', 'ABCDEF'),
  });
  world.held.length = 0;
  render(<ServicePanel pilotId={world.pilotId} />);

  expect(screen.queryByRole('button', { name: 'Learn Trade' })).toBeNull();
  await act(async () => {
    const answers = [
      learnTrade(world.pilotId, Role.VEHICLE_DRIVER),
      trainCommandSkill(world.pilotId, 'leadership'),
    ];
    await drain(world.held);
    expect(await Promise.all(answers)).toMatchObject([
      { applied: false },
      { applied: false },
    ]);
  });
  expect(world.held).toEqual([]);
});

it('changes nothing without the experience for it', async () => {
  const world = await openWorld(0);
  let answer: Awaited<ReturnType<typeof learnTrade>> | undefined;
  await act(async () => {
    const asked = learnTrade(world.pilotId, Role.VEHICLE_DRIVER);
    await drain(world.held);
    answer = await asked;
  });
  expect(answer).toMatchObject({ applied: false });
  expect(rosterEntry(world.pilotId).trades).toBeUndefined();
});

it('keeps the second job somebody crews a unit by', async () => {
  const world = await openWorld(0);
  const roster = useCampaignRosterStore.getState();
  const unit = { unitId: 'tank', unitName: 'Manticore' };
  roster.addUnit({
    ...unit,
    unitRef: 'manticore-heavy-tank',
    chassisVariant: 'Manticore',
    readiness: 'Ready',
  });
  roster.assignPilot(unit.unitId, world.pilotId);
  roster.applyPilotPatches(
    new Map([
      [
        world.pilotId,
        { trades: [Role.VEHICLE_DRIVER], secondaryRole: Role.VEHICLE_DRIVER },
      ],
    ]),
  );
  const { campaign } = world.store.getState();
  world.store.getState().updateCampaign({
    unitMaxStates: {
      ...campaign!.unitMaxStates,
      [unit.unitId]: {
        unitId: unit.unitId,
        crewRole: Role.VEHICLE_DRIVER,
      } as IUnitMaxState,
    },
  });
  expect(chooseSecondJob(world.pilotId, undefined)).toMatchObject({
    applied: false,
    reason: expect.stringContaining('Take them out of it first.'),
  });
  useCampaignRosterStore.getState().unassignPilot(world.pilotId);
  expect(chooseSecondJob(world.pilotId, undefined).applied).toBe(true);
});
