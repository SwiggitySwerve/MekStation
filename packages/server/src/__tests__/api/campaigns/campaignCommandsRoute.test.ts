/**
 * /api/campaigns/[id]/commands (task 1.2; caller authority for finding
 * #28).
 *
 * Two jobs, both pinned here:
 *
 * 1. The pipeline keeps its failure modes distinguishable; this pins
 *    that the route does not flatten them on the way out. A caller that
 *    saw one status for all of them would retry the ones that can never
 *    succeed and give up on the ones that would.
 * 2. The actor is the VERIFIED caller. This route used to read
 *    `authorPlayerId` straight from the request body and hand it to the
 *    pipeline as the command's author, so anyone who could reach it
 *    could append to a campaign's journal wearing another participant's
 *    identity - attribution in the event log was forgeable. The body
 *    field is now refused outright rather than ignored, so a client
 *    still sending it is told the contract moved instead of silently
 *    having its claim dropped.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import commandsHandler from '@/pages/api/campaigns/[id]/commands';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { postCommand } from './campaignJournalEffectsFixture';
import { seedRow } from './campaignLifecycleGateFixture';
import {
  type IHolder,
  mintHolder,
  seedJournalCampaign,
  storedCampaign,
  repairsSpend,
} from './campaignRouteFixture';

const CAMPAIGN_ID = 'campaign-command-route';
const NOW = '3025-01-03T00:00:00.000Z';

/** Binds one durable seat on the campaign's co-op session. */
function seat(participantId: string, role: 'gm' | 'player'): void {
  bindCampaignSessionParticipant({
    campaignId: CAMPAIGN_ID,
    sessionId: `session-${CAMPAIGN_ID}`,
    participantId,
    seat: role,
    boundAt: '2026-08-23T00:00:00.000Z',
  });
}

const COOP_MATCH_ID = 'match-command-route';

/**
 * Stores the campaign's own record. The route reads the session scope a
 * token must carry off THIS row, so a suite with no row could not tell a
 * record-derived scope from a caller-supplied one.
 */
function storeCampaignRow(
  matchId?: string,
  bodyPatch: Partial<SerializedCampaign['body']> = {},
): void {
  const base = storedCampaign(CAMPAIGN_ID);
  const record: SerializedCampaign = {
    ...base,
    body: {
      ...base.body,
      ...bodyPatch,
      ...(matchId
        ? { coopSession: { mode: 'host', roomCode: 'ROOM01', matchId } }
        : {}),
    },
  };
  seedRow(record);
}

const repairs = repairsSpend(CAMPAIGN_ID);
const spend = (amount: number, intentId = 'intent-route') =>
  repairs(amount, intentId);

const post = (body: Body, wire?: string) =>
  postCommand(CAMPAIGN_ID, body, wire);

describe('campaign commands route', () => {
  let caller: IHolder;

  beforeEach(async () => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    await seedJournalCampaign(CAMPAIGN_ID, NOW);
    storeCampaignRow();
    caller = await mintHolder('command-route');
    seat(caller.playerId, 'player');
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('commits a valid command and returns the projected state', async () => {
    const result = await post(
      { intent: spend(250_000), commandId: 'cmd-1' },
      caller.wire,
    );

    expect(result.status).toBe(200);
    expect(result.json.kind).toBe('committed');
    expect((result.json.state as { balance: number }).balance).toBe(750_000);
  });

  it('attributes the commit to the TOKEN, never to anything the caller said', async () => {
    const result = await post(
      { intent: spend(1_000), commandId: 'cmd-actor' },
      caller.wire,
    );

    expect(result.status).toBe(200);
    // The journal's own record of who did this. It has to be the
    // verified principal: a forgeable author makes every later audit of
    // the campaign log worthless.
    const events = result.json.events as Array<{ authorPlayerId?: string }>;
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event.authorPlayerId).toBe(caller.playerId);
    }
  });

  it('refuses an unauthenticated command - the journal must not take an unnamed actor', async () => {
    const result = await post({
      intent: spend(1_000),
      commandId: 'cmd-anon',
    });

    expect(result.status).toBe(401);
    // Nothing committed: the balance is untouched for the next caller.
    const after = await post(
      { intent: spend(1), commandId: 'cmd-probe' },
      caller.wire,
    );
    expect((after.json.state as { balance: number }).balance).toBe(999_999);
  });

  it('refuses a verified caller who holds no seat on this campaign', async () => {
    const outsider = await mintHolder('command-route');
    const result = await post(
      { intent: spend(1_000), commandId: 'cmd-outsider' },
      outsider.wire,
    );

    expect(result.status).toBe(403);
    expect(result.json).toMatchObject({ reason: 'not-campaign-participant' });
  });

  it('accepts a seated GM as readily as a seated player', async () => {
    const gm = await mintHolder('command-route');
    seat(gm.playerId, 'gm');
    const result = await post(
      { intent: spend(1_000), commandId: 'cmd-gm' },
      gm.wire,
    );

    // Commanding is a participant action, not a GM-only one: both seats
    // command, and only a stranger is refused.
    expect(result.status).toBe(200);
    expect(result.json.kind).toBe('committed');
  });

  it('REFUSES a body that names its own actor, rather than ignoring it', async () => {
    const result = await post(
      {
        intent: spend(1_000),
        commandId: 'cmd-forged',
        authorPlayerId: 'pid-somebody-else',
      },
      caller.wire,
    );

    // Silently dropping the field would leave a client believing it had
    // attributed the command, and would leave the old forged-actor call
    // shape working. The refusal is how a stale client learns.
    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({ reason: 'author-not-accepted' });
  });

  it('binds a scoped token to the campaign OWN session, not one the caller names', async () => {
    // The campaign advertises its session; a token minted for a
    // different one must not satisfy the check by naming that one.
    storeCampaignRow(COOP_MATCH_ID);
    const right = await mintHolder('command-route', {
      scope: { kind: 'campaign-session', id: COOP_MATCH_ID },
    });
    const wrong = await mintHolder('command-route', {
      scope: { kind: 'campaign-session', id: 'match-somewhere-else' },
    });
    seat(right.playerId, 'player');
    seat(wrong.playerId, 'player');

    const accepted = await post(
      { intent: spend(1_000), commandId: 'cmd-scope-ok' },
      right.wire,
    );
    expect(accepted.status).toBe(200);

    const refused = await post(
      { intent: spend(1_000), commandId: 'cmd-scope-bad' },
      wrong.wire,
    );
    expect(refused.status).toBe(401);
  });

  it('reports an unaffordable command as 422, not as a conflict', async () => {
    const result = await post(
      { intent: spend(9_000_000), commandId: 'cmd-2' },
      caller.wire,
    );

    // 422 says "the campaign cannot do this" — retrying it forever would
    // never help, which is exactly what a 409 would invite.
    expect(result.status).toBe(422);
    expect(result.json.kind).toBe('rejected');
  });

  it('answers a retried command with success, not a duplicate error', async () => {
    await post({ intent: spend(100_000), commandId: 'cmd-retry' }, caller.wire);

    const retry = await post(
      { intent: spend(100_000), commandId: 'cmd-retry' },
      caller.wire,
    );

    // The command committed once, which is what the caller wanted.
    expect(retry.status).toBe(200);
    expect(retry.json.kind).toBe('duplicate');
  });

  it('blocks a campaign that never migrated, distinctly from a rejection', async () => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    seat(caller.playerId, 'player');

    const result = await post(
      { intent: spend(1), commandId: 'cmd-3' },
      caller.wire,
    );

    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({
      kind: 'blocked',
      reason: 'campaign-not-on-journal-authority',
    });
  });

  it('rejects an intent aimed at a different campaign', async () => {
    const result = await post(
      {
        intent: { ...spend(1), campaignId: 'some-other-campaign' },
        commandId: 'cmd-4',
      },
      caller.wire,
    );

    expect(result.status).toBe(400);
  });

  it('requires a command id so a retry can be recognised', async () => {
    const result = await post({ intent: spend(1) }, caller.wire);

    // Without one, every retry would be a fresh command - and a retried
    // spend would take the money twice.
    expect(result.status).toBe(400);
  });

  /**
   * Phase 3 keeps SetHouseRules out of shared commands; no co-op seat may
   * edit rules through this route.
   */
  it.each(['gm', 'player'] as const)(
    'refuses SetHouseRules from a %s seat without committing',
    async (role) => {
      const holder =
        role === 'player' ? caller : await mintHolder('command-route');
      if (role === 'gm') seat(holder.playerId, 'gm');

      const result = await post(
        {
          intent: {
            campaignId: CAMPAIGN_ID,
            intentId: `intent-rules-${role}`,
            kind: 'SetHouseRules',
            payload: {
              baseId: 'mekstation',
              baseVersion: 1,
              revision: 1,
              overrides: { rangedPenaltyPerWound: 0 },
            },
          },
          commandId: `cmd-rules-${role}`,
        },
        holder.wire,
      );

      expect(result.status).toBe(400);
      expect(result.json).toMatchObject({ reason: 'malformed-intent' });
      const probe = await post(
        { intent: spend(1), commandId: `cmd-after-rules-${role}` },
        holder.wire,
      );
      expect(probe.status).toBe(200);
      expect(probe.json.state).not.toHaveProperty('houseRules');
      expect((probe.json.state as { balance: number }).balance).toBe(999_999);
    },
  );

  it('allows only POST', async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET' as RequestMethod,
      query: { id: CAMPAIGN_ID },
    });
    await commandsHandler(req, res);

    expect(res._getStatusCode()).toBe(405);
  });

  // K14b: a guest seat used to POST a HirePilot naming its own recruit and
  // price, and it committed with no GM review. The intent is now strictly
  // parsed, a HirePilot is refused, and a HireOffer takes both facts from
  // the market offer the source record holds.
  describe('hiring from the market', () => {
    const OFFER = {
      id: 'offer-route',
      name: 'Stored Recruit',
      role: 'pilot',
      experienceLevel: 'regular',
      skills: { gunnery: 4 },
      hireCost: 120_000,
      expirationDate: '3999-12-31',
    };

    function hireOffer(payload: Record<string, unknown>): ICampaignIntent {
      return {
        campaignId: CAMPAIGN_ID,
        intentId: 'intent-hire-route',
        kind: 'HireOffer',
        payload,
      } as unknown as ICampaignIntent;
    }

    beforeEach(() => {
      storeCampaignRow(undefined, {
        personnelMarket: [
          OFFER,
        ] as unknown as SerializedCampaign['body']['personnelMarket'],
        rosterProjection: {
          campaignId: CAMPAIGN_ID,
          units: [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        },
      });
    });

    it('takes the recruit and the price from the stored offer', async () => {
      const result = await post(
        { intent: hireOffer({ offerId: OFFER.id }), commandId: 'cmd-hire' },
        caller.wire,
      );

      expect(result.status).toBe(200);
      const events = result.json.events as Array<{
        type: string;
        payload: unknown;
      }>;
      expect(events.map((event) => event.type)).toStrictEqual([
        'FundsChanged',
        'PilotHired',
      ]);
      expect(events[1].payload).toStrictEqual({
        pilot: { pilotId: 'hired-offer-route', name: 'Stored Recruit' },
        cost: 120_000,
      });
      expect((result.json.state as { balance: number }).balance).toBe(880_000);
    });

    it('refuses a guest HireOffer carrying a forged recruit and price, before the pipeline', async () => {
      const result = await post(
        {
          intent: hireOffer({
            offerId: OFFER.id,
            pilot: { pilotId: 'pilot-forged', name: 'Forged Ace' },
            cost: 0,
          }),
          commandId: 'cmd-forged-offer',
        },
        caller.wire,
      );

      expect(result.status).toBe(400);
      expect(result.json).toMatchObject({ reason: 'malformed-intent' });
      const replay = await post(
        { intent: spend(1), commandId: 'cmd-after-forged' },
        caller.wire,
      );
      // Nothing was hired: the balance only moved by the probe spend.
      expect((replay.json.state as { balance: number }).balance).toBe(999_999);
    });

    it('refuses a guest HirePilot naming its own recruit and price', async () => {
      const result = await post(
        {
          intent: {
            campaignId: CAMPAIGN_ID,
            intentId: 'intent-forged-hire',
            kind: 'HirePilot',
            payload: { pilot: { pilotId: 'p-x', name: 'Forged' }, cost: 0 },
          },
          commandId: 'cmd-forged-hire',
        },
        caller.wire,
      );

      expect(result.status).toBe(422);
      expect(result.json).toStrictEqual({
        kind: 'rejected',
        reason: 'hire-requires-market-offer',
      });
    });

    it('refuses an intent whose payload is not the declared shape', async () => {
      const result = await post(
        {
          intent: {
            ...spend(1),
            payload: { amount: 'all of it', reason: 'repairs' },
          },
          commandId: 'cmd-shapeless',
        },
        caller.wire,
      );

      expect(result.status).toBe(400);
      expect(result.json).toMatchObject({ reason: 'malformed-intent' });
    });
  });
});
