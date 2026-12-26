/**
 * A co-op mission with hidden information: who may read what about the enemy,
 * and that nobody can work the enemy out from the campaign.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import { recordFor } from '@/api-routes/doorGuest';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  missionBattleTerms,
  selectBattleOpponents,
} from '@/lib/campaign/encounter/battleOpponents';
import { enemyLancesOf } from '@/lib/campaign/encounter/enemyLances';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import type { openRouteFixture } from './coopMissionCreate.harness';

import { getMatchHostRegistry } from '../MatchHostRegistry';
import {
  nextFrame,
  openAnnouncementFixture,
} from './coopMissionAnnouncement.harness';
import {
  expectedOpponents,
  fixtureIdentity,
} from './coopMissionCreate.fixture';
import { MissionReplySchema, post } from './coopMissionCreate.harness';
import { crewSocket } from './coopUnitControl.test-helpers';

const CAMPAIGN = 'hidden-mission-campaign';
const SEED = 3141592653;

type Fixture = Awaited<ReturnType<typeof openAnnouncementFixture>>;
let fixture: Fixture;

afterEach(() => fixture.close());

async function open(
  options: Parameters<typeof openRouteFixture>[0] = {},
): Promise<void> {
  fixture = await openAnnouncementFixture({ campaignId: CAMPAIGN, ...options });
  getSQLiteService()
    .getDatabase()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.rngSeed',?) WHERE id=?",
    )
    .run(SEED, CAMPAIGN);
}

const hiddenRequest = () => ({
  ...fixture.request,
  config: {
    ...fixture.request.config,
    fogOfWar: true,
    fogDetail: 'exact' as const,
  },
});

async function launch(
  request: unknown = hiddenRequest(),
): Promise<ReturnType<typeof MissionReplySchema.parse>> {
  const response = await post(request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return MissionReplySchema.parse(response.body);
}

async function get(
  matchId: string,
  identity: ReturnType<typeof fixtureIdentity>,
): Promise<{ readonly status: number; readonly text: string }> {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id: matchId },
    headers: {
      host: '127.0.0.1:3639',
      authorization: `Bearer ${identity.wireToken}`,
    },
  });
  await matchHandler(req, res);
  return { status: res.statusCode, text: res._getData() as string };
}

/** The enemy as the server stored it. */
async function enemyOf(matchId: string) {
  const meta = await fixture.store.getMatchMeta(matchId);
  const enemy = (meta.unitBootstrap ?? []).filter(
    ({ side }) => side === 'opponent',
  );
  expect(enemy.length).toBeGreaterThan(0);
  return enemy;
}

/** Everything that would name an enemy unit. */
const names = (enemy: Awaited<ReturnType<typeof enemyOf>>) =>
  enemy.flatMap(({ unitId, unitRef }) => [unitId, unitRef]);

/**
 * What no player may read: the enemy, and the launch's fingerprint. That is a
 * plain hash of units a player knows and the enemy, so guesses can be tested.
 */
async function secretsOf(matchId: string): Promise<readonly string[]> {
  const { coopMission } = await fixture.store.getMatchMeta(matchId);
  assert(coopMission?.requestFingerprint);
  return [...names(await enemyOf(matchId)), coopMission.requestFingerprint];
}

const holds = (text: string, words: readonly string[]) =>
  words.filter((word) => text.includes(word));

describe('what the routes tell of a hidden mission', () => {
  it('blocks a hidden custom mission before the playing host starts it', async () => {
    await open();
    const body = hiddenRequest();
    const request = {
      ...body,
      config: { ...body.config, customObjective: 'Hold the gate.' },
    };
    const reply = await post(request, fixture.host);
    expect(reply).toMatchObject({
      status: 409,
      body: {
        code: 'COOP_MISSION_NEEDS_GAME_MASTER',
        error: expect.stringMatching(/Command HQ.*hidden information/i),
      },
    });
    // No mission was created. The host can correct the setup immediately.
    const opened = await launch({
      ...request,
      config: { ...request.config, fogOfWar: false, fogDetail: undefined },
    });
    const meta = await fixture.store.getMatchMeta(opened.missionMatchId);
    expect(meta.config.customObjective).toBe('Hold the gate.');
  });

  it('lets a nondeploying game master decide a hidden custom mission', async () => {
    await open({ fieldCommander: fixtureIdentity().playerId });
    const body = hiddenRequest();
    const opened = await launch({
      ...body,
      config: { ...body.config, customObjective: 'Hold the gate.' },
    });
    const meta = await fixture.store.getMatchMeta(opened.missionMatchId);
    expect(meta.coopMission?.deployingPlayerIds).not.toContain(
      fixture.host.playerId,
    );
    expect(meta.config.customObjective).toBe('Hold the gate.');

    const combat = getMatchHostRegistry().get(meta.matchId);
    assert.ok(combat);
    fixture.entry.syncSession.noteGmConnected();
    for (const playerId of meta.playerIds)
      expect(await combat.admitSocket(crewSocket(), playerId)).not.toBeNull();
    const reply = await combat.handleIntent(
      {
        kind: 'Intent',
        matchId: meta.matchId,
        ts: new Date().toISOString(),
        playerId: fixture.host.playerId,
        intentId: 'rule',
        intent: { kind: 'DeclareResult', winner: 'player' },
      },
      'route-connection',
      fixture.host.playerId,
    );
    expect(reply.filter((frame) => frame.kind === 'Error')).toEqual([]);
    expect(combat.getSessionForTests().currentState.result).toMatchObject({
      winner: 'player',
      reason: 'objective',
    });
  });

  it('tells players who fight nothing of the enemy, the host included', async () => {
    await open();
    const reply = await launch();
    const secrets = await secretsOf(reply.missionMatchId);
    expect(holds(JSON.stringify(reply), secrets)).toEqual([]);
    expect(reply.meta.unitBootstrap.map(({ side }) => side)).toEqual([
      'player',
      'player',
    ]);
    for (const player of [fixture.host, fixture.guest]) {
      const { status, text } = await get(reply.missionMatchId, player);
      expect(status).toBe(200);
      expect(text).toContain('unit-guest');
      expect(holds(text, secrets)).toEqual([]);
    }
  });

  it('answers a repeated launch no more openly than the first', async () => {
    await open();
    const { missionMatchId } = await launch();
    const again = await post(hiddenRequest(), fixture.host);
    expect(again.status).toBeLessThan(300);
    expect(MissionReplySchema.parse(again.body).missionMatchId).toBe(
      missionMatchId,
    );
    const secrets = await secretsOf(missionMatchId);
    expect(holds(JSON.stringify(again.body), secrets)).toEqual([]);
  });

  it('tells the guest on the campaign connection neither the enemy nor the seed', async () => {
    await open();
    const socket = await fixture.join();
    const announced = nextFrame(socket);
    const { missionMatchId } = await launch();
    await announced;
    const late = await fixture.join();
    const secrets = await secretsOf(missionMatchId);
    for (const each of [socket, late]) {
      const text = JSON.stringify(each.sent);
      expect(text).toContain('unit-guest');
      expect(holds(text, [...secrets, 'rngSeed', String(SEED)])).toEqual([]);
    }
    const { text } = await get(missionMatchId, fixture.guest);
    expect(holds(text, ['rngSeed', String(SEED)])).toEqual([]);
  });
});

describe('the enemy of a hidden mission', () => {
  /** The enemy somebody works out who has this campaign and knows the rules. */
  function workedOut(seed: string): readonly string[] {
    const stored = readCampaign(CAMPAIGN);
    assert.ok(stored.kind === 'ok');
    const { body } = stored.record;
    const refs = ['atlas-as7-d', 'marauder-mad-3r'];
    return selectBattleOpponents({
      battle: missionBattleTerms(
        'mission-1',
        body.missions.find(([id]) => id === 'mission-1')?.[1],
        body.currentDate,
      ),
      equipment: undefined,
      lances: enemyLancesOf(body.options, undefined),
      playerBV: fieldedBattleValue(
        CAMPAIGN,
        refs.map((unitRef) => ({ unitRef })),
      ),
      playerUnits: refs.length,
      seed,
    }).map(({ unitRef }) => unitRef);
  }

  it('cannot be worked out from a guest copy of the campaign', async () => {
    await open();
    const { missionMatchId } = await launch();
    const enemy = (await enemyOf(missionMatchId)).map(({ unitRef }) => unitRef);

    const stored = readCampaign(CAMPAIGN);
    assert.ok(stored.kind === 'ok');
    const copy = recordFor(
      { headers: { [DOOR_GUEST_HEADER]: encodeURIComponent(CAMPAIGN) } },
      stored.record,
    );
    expect(holds(JSON.stringify(copy), ['rngSeed', String(SEED)])).toEqual([]);
    const { rngSeed } = copy.body as { readonly rngSeed?: number };
    const drawnFrom = `${CAMPAIGN}:mission-1`;
    const guess = resolveCampaignSeed({ id: CAMPAIGN, rngSeed });
    expect(workedOut(drawnFrom)).not.toEqual(enemy);
    expect(workedOut(`${drawnFrom}:${guess}`)).not.toEqual(enemy);
    // With the seed the same sum gives the enemy: only the seed keeps it.
    expect(workedOut(`${drawnFrom}:${SEED}`)).toEqual(enemy);
  });

  it('is drawn as before when nothing is hidden', async () => {
    await open();
    const { missionMatchId, meta } = await launch(fixture.request);
    const enemy = expectedOpponents(CAMPAIGN, 'mission-1');
    expect(
      (await enemyOf(missionMatchId)).map(({ unitId, unitRef }) => ({
        unitId,
        unitRef,
        side: 'opponent',
      })),
    ).toEqual(enemy);
    expect(meta.unitBootstrap).toHaveLength(2 + enemy.length);
  });
});
