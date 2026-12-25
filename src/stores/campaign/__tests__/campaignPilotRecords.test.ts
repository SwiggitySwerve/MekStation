/**
 * Experience a pilot earns in a campaign joins the one total the upgrade
 * buttons spend from. The day commit, stores, routes, pilot service and
 * SQLite are the real ones (campaignDayWorld, heldPilotRequests).
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';

import campaignRosterHandler from '@/pages/api/pilots/campaign-roster';
import { buildGameUnitsFromEncounter } from '@/services/encounter/encounterToGameSession';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  drain,
  flush,
  serverPilot,
  vaultPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { hireCandidate } from '@/stores/campaign/campaignCommandActions';
import {
  resetCampaignPilotRecordsForTests,
  syncCampaignPilotRecords,
} from '@/stores/campaign/campaignPilotRecords';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import {
  buildBattleWorld,
  resetDayWorld,
  type DayWorldMode,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

/** What a save from before this rule holds: two totals that never met. */
const OLD_VAULT_XP = 5;
const OLD_ROSTER_XP = 10;

const xpOf = (pilotId: string) => serverPilot(pilotId)?.career?.xp;
const rosterEntry = (pilotId: string): ICampaignRosterEntry =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)!;

const setEntry = (
  pilotId: string,
  changes: Partial<ICampaignRosterEntry>,
): void => {
  useCampaignRosterStore.setState(({ pilots }) => ({
    pilots: pilots.map((p) =>
      p.pilotId === pilotId ? { ...p, ...changes } : p,
    ),
  }));
};

async function buildWorld(mode: DayWorldMode = 'single') {
  const world = await buildBattleWorld(mode);
  getSQLiteService()
    .getDatabase()
    .prepare('UPDATE pilots SET xp = ?, total_xp_earned = ? WHERE id = ?')
    .run(OLD_VAULT_XP, OLD_VAULT_XP, world.pilotId);
  setEntry(world.pilotId, {
    xp: OLD_ROSTER_XP,
    campaignXpEarned: OLD_ROSTER_XP,
  });
  const send = async <T>(work: () => Promise<T>): Promise<T> => {
    const result = work();
    await drain(world.held);
    return result;
  };
  return { ...world, send };
}

beforeEach(resetDayWorld);
afterEach(resetDayWorld);

it('lets a pilot spend what a battle earned, and keeps both older totals', async () => {
  const { store, held, pilotId, send } = await buildWorld();
  expect(store.getState().advanceDay()).not.toBeNull();
  await drain(held);

  const battleXp = rosterEntry(pilotId).campaignXpEarned - OLD_ROSTER_XP;
  expect(battleXp).toBeGreaterThan(0);
  const total = OLD_VAULT_XP + OLD_ROSTER_XP + battleXp;
  expect(xpOf(pilotId)).toBe(total);
  expect(vaultPilot(pilotId)?.career?.xp).toBe(total);

  expect(
    await send(() =>
      usePilotStore.getState().improveGunnery(pilotId, { xpCostMultiplier: 1 }),
    ),
  ).toBe(true);
  expect(serverPilot(pilotId)?.skills.gunnery).toBe(3);
  expect(xpOf(pilotId)).toBe(total - 16);
});

it('adds nothing when the same roster is sent again, after a reload or a spend', async () => {
  const { store, held, pilotId, send } = await buildWorld();
  store.getState().advanceDay();
  await drain(held);
  await send(() =>
    usePilotStore.getState().improveGunnery(pilotId, { xpCostMultiplier: 1 }),
  );
  const afterSpending = xpOf(pilotId);

  resetCampaignPilotRecordsForTests();
  expect(await send(syncCampaignPilotRecords)).toBe(true);
  expect(xpOf(pilotId)).toBe(afterSpending);
});

it('adds nothing for a day played again from an earlier save', async () => {
  const { store, held, pilotId, send } = await buildWorld();
  const earlier = rosterEntry(pilotId);
  store.getState().advanceDay();
  await drain(held);
  const total = xpOf(pilotId);
  const later = rosterEntry(pilotId);

  for (const entry of [earlier, later]) {
    setEntry(pilotId, entry);
    await send(syncCampaignPilotRecords);
    expect(xpOf(pilotId)).toBe(total);
  }
});

it('sends nothing for a day that was not saved', async () => {
  const { store, held, pilotId } = await buildWorld();
  store.setState({
    saveCampaign: () => ({ committed: false, reason: 'disk full' }),
  });
  expect(store.getState().advanceDay()).toBeNull();
  await flush();
  expect(held.filter((r) => r.method === 'POST')).toEqual([]);
  expect(xpOf(pilotId)).toBe(OLD_VAULT_XP);
});

it('keeps the experience for the next try when the request fails', async () => {
  const { held, pilotId, send } = await buildWorld();
  const first = syncCampaignPilotRecords();
  await flush();
  const request = held.find((r) => r.method === 'POST')!;
  request.done = true;
  request.fail(new Error('offline'));
  expect(await first).toBe(false);
  expect(xpOf(pilotId)).toBe(OLD_VAULT_XP);

  expect(await send(syncCampaignPilotRecords)).toBe(true);
  expect(xpOf(pilotId)).toBe(OLD_VAULT_XP + OLD_ROSTER_XP);
});

it('credits the host of a shared campaign and sends nothing for a guest', async () => {
  const { store, held, pilotId, send } = await buildWorld('coop');
  const campaign = store.getState().campaign!;
  store.setState({
    campaign: {
      ...campaign,
      coopSession: { ...campaign.coopSession!, mode: 'guest' },
    },
  });
  await send(syncCampaignPilotRecords);
  expect(held.filter((r) => r.method === 'POST')).toEqual([]);

  store.setState({ campaign });
  await send(syncCampaignPilotRecords);
  expect(xpOf(pilotId)).toBe(OLD_VAULT_XP + OLD_ROSTER_XP);
});

it('sends a hired recruit into battle with the skills of the offer', async () => {
  const { store, held } = await buildWorld();
  const campaign = store.getState().campaign!;
  store.getState().updateCampaign({
    finances: { transactions: [], balance: new Money(100_000) },
    personnelMarket: [
      {
        id: 'offer-1',
        name: 'Ace',
        role: CampaignPersonnelRole.PILOT,
        experienceLevel: MarketExperienceLevel.ELITE,
        skills: { gunnery: 2, piloting: 3 },
        hireCost: 1_000,
        expirationDate: campaign.currentDate.toISOString().slice(0, 10),
      },
    ],
  } as Partial<ICampaignWithCommand>);
  expect(hireCandidate('offer-1')).toEqual({ applied: true });
  void syncCampaignPilotRecords();
  await drain(held);

  const force = {
    id: 'force',
    name: 'Force',
    assignments: [
      { id: 'slot', unitId: 'atlas-as7-d', pilotId: 'hired-offer-1' },
    ],
  } as unknown as IForce;
  const { units } = buildGameUnitsFromEncounter(
    {
      playerForce: { forceId: 'force' },
      mapConfig: {},
    } as unknown as IEncounter,
    {
      getForceById: () => force,
      getPilotById: (id) => vaultPilot(id) ?? null,
    },
  );
  expect(units).toEqual([
    expect.objectContaining({ name: 'Ace', gunnery: 2, piloting: 3 }),
  ]);
});

it('gives a recruit a record with the skills of the offer, once', async () => {
  const { pilotId, send } = await buildWorld();
  useCampaignRosterStore.getState().addPilot({
    ...rosterEntry(pilotId),
    pilotId: 'hired-offer-1',
    pilotName: 'Ace',
    xp: 0,
    campaignXpEarned: 0,
    statblockData: { name: 'Ace', gunnery: 2, piloting: 3 },
  });
  for (let round = 0; round < 2; round += 1) {
    resetCampaignPilotRecordsForTests();
    await send(syncCampaignPilotRecords);
  }
  expect(serverPilot('hired-offer-1')).toMatchObject({
    name: 'Ace',
    skills: { gunnery: 2, piloting: 3 },
  });
});

it('gives no ability but a priced implant through the roster', async () => {
  const { pilotId, send } = await buildWorld();
  setEntry(pilotId, { implants: ['iron_man', 'pl_masc', 'vdni'] });
  expect(await send(syncCampaignPilotRecords)).toBe(true);
  expect(serverPilot(pilotId)?.abilities.map((a) => a.abilityId)).toEqual([
    'vdni',
  ]);

  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    body: {
      campaignId: 'campaign-1',
      pilots: [{ pilotId, earned: 0, unspent: 0, implants: ['iron_man'] }],
    },
  });
  campaignRosterHandler(req, res);
  expect(res._getStatusCode()).toBe(400);
  expect(serverPilot(pilotId)?.abilities).toHaveLength(1);
});

it("gives the pilot record a new veteran's ability once", async () => {
  const { pilotId, send } = await buildWorld();
  setEntry(pilotId, { veteranAbility: 'iron_man' });
  for (let round = 0; round < 2; round += 1) {
    resetCampaignPilotRecordsForTests();
    expect(await send(syncCampaignPilotRecords)).toBe(true);
  }
  expect(serverPilot(pilotId)?.abilities.map((a) => a.abilityId)).toEqual([
    'iron_man',
  ]);
});

it('leaves a pilot Fit who bought it after becoming an Unfit veteran', async () => {
  const { pilotId, send } = await buildWorld();
  setEntry(pilotId, { veteranAbility: 'flaw_unfit', xp: 50 });
  expect(await send(syncCampaignPilotRecords)).toBe(true);
  const own = () => serverPilot(pilotId)?.abilities.map((a) => a.abilityId);
  expect(own()).toEqual(['flaw_unfit']);

  const { purchaseSPA } = usePilotStore.getState();
  expect(await send(() => purchaseSPA(pilotId, 'atow_fit'))).toBe(true);
  resetCampaignPilotRecordsForTests();
  expect(await send(syncCampaignPilotRecords)).toBe(true);
  expect(own()).toEqual(['atow_fit']);
  expect(vaultPilot(pilotId)?.abilities.map((a) => a.abilityId)).toEqual([
    'atow_fit',
  ]);
});
