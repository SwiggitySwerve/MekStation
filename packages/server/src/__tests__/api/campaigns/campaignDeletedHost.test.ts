/**
 * No host opens on a campaign that was deleted, neither for a new session nor
 * for an old match that is asked for again; one that was never stored here is
 * still hosted from its match. Real SQLite on a temp file, the live create
 * route and the shared registry.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { setImmediate as microtasksDone } from 'node:timers/promises';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import matchesHandler from '@/pages/api/multiplayer/matches';
import { deleteCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  callId,
  createJournalNative,
  envelopeOf,
  eventTypes,
  intentOf,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { disjointCampaign, mintHolder } from './campaignRouteFixture';

let mockJournal = true;
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => mockJournal,
}));

const ID = 'deleted-host';
const MATCH = 'old-match';
let matches: InMemoryMatchStore;

const coopCampaign = {
  campaignId: ID,
  state: createEmptyCampaignState(ID),
  arbitrationMode: 'host-review',
} as const;
const config = { mapRadius: 8, turnLimit: 20, fogOfWar: false };

/** A co-op match the store kept from before a restart. */
async function keptMatch(): Promise<void> {
  const now = '2026-12-31T00:00:00.000Z';
  await matches.createMatch({
    matchId: MATCH,
    hostPlayerId: 'gm',
    playerIds: ['gm'],
    sideAssignments: [{ playerId: 'gm', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config,
    layout: '1v1',
    roomCode: 'ABC234',
    coopCampaign,
  });
}

useTempCampaignDatabase('deleted-host-');
beforeEach(() => {
  mockJournal = true;
  matches = new InMemoryMatchStore({ quiet: true });
  _setDefaultMatchStoreForTests(matches);
  _resetRateLimitBucketsForTests();
});
afterEach(() => {
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
});

it('refuses a new session whose campaign is deleted before its host opens', async () => {
  await createJournalNative(ID);
  const events = eventTypes(ID);
  const registry = getCampaignHostRegistry();
  const { register } = registry;
  // The route has checked the record by now and given the host their seat.
  const opening = jest.spyOn(registry, 'register');
  opening.mockImplementationOnce((...input) => {
    expect(deleteCampaign(ID)).toEqual({ kind: 'ok' });
    return register(...input);
  });
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    headers: {
      authorization: `Bearer ${(await mintHolder('deleted-host-gm')).wire}`,
    },
    body: {
      config,
      layout: '1v1',
      hostSeatKind: 'spectator',
      displayName: 'Host',
      coopCampaign,
    },
  });
  await matchesHandler(req, res);

  expect(opening).toHaveBeenCalledTimes(1);
  expect(res._getStatusCode()).toBe(500);
  expect(res._getJSONData()).toEqual({
    error: 'This campaign was deleted, so it cannot be hosted.',
  });
  const [{ matchId, status }] = await matches.listMatches();
  expect(status).toBe('completed');
  // The page asks for the match again.
  expect(await registry.getOrCreate(matchId)).toBeNull();
  expect(registry.liveEntryFor(ID)).toBeNull();
  expect(eventTypes(ID)).toEqual(events);
});

it.each([
  { log: 'with a shared log', journal: true },
  { log: 'without one', journal: false },
])('gives an old match of a deleted campaign $log no host', async (row) => {
  mockJournal = row.journal;
  if (row.journal) await createJournalNative(ID);
  else
    await callId('PUT', ID, {
      envelope: envelopeOf(disjointCampaign(ID), 0),
      baseVersion: 0,
    });
  await keptMatch();
  const events = eventTypes(ID);
  const registry = getCampaignHostRegistry();
  let goOn = (): void => undefined;
  const deleting = registry.inTurn(ID, async () => {
    await new Promise<void>((resolve) => (goOn = resolve));
    expect(deleteCampaign(ID)).toEqual({ kind: 'ok' });
  });
  await Promise.resolve();
  const opening = registry.getOrCreate(MATCH);
  // As far as the turn: the delete has it.
  await microtasksDone();
  goOn();
  await deleting;

  expect(await opening).toBeNull();
  expect(await registry.getOrCreate(MATCH)).toBeNull();
  expect(registry.liveEntryFor(ID)).toBeNull();
  expect(eventTypes(ID)).toEqual(events);
});

it('goes on hosting a campaign that was never stored here, also after a restart', async () => {
  await keptMatch();
  const advance = async (intentId: string): Promise<number> => {
    const entry = await getCampaignHostRegistry().getOrCreate(MATCH);
    if (!entry) throw new Error('No host');
    const answer = await entry.host.applyHostIntent(
      intentOf(ID, intentId, 'AdvanceDay', {}),
    );
    expect(answer.ok).toBe(true);
    return entry.host.getState().day;
  };
  const day = await advance('first-day');
  // Its log now names the campaign, and there is still no record.
  _resetCampaignHostRegistry();
  expect(await advance('second-day')).toBe(day + 1);
});
