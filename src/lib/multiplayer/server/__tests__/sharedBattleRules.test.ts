/**
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import { readSoloJournalState } from '@/lib/campaign/authority/soloJournal';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseCampaignIntent } from '@/types/campaign/campaignSyncSchemas';
import {
  sharedRulesViewSchema,
  type SharedRulesView,
} from '@/types/campaign/SharedBattleRules';
import { CampaignHostIntentSchema } from '@/types/multiplayer/Protocol';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { rebuildSessionFromEvents } from '../MatchRecovery';
import {
  acceptFixtureParticipation,
  fixtureIdentity,
  missionRequest,
  FIXTURE_AT,
} from './coopMissionCreate.fixture';
import {
  openRouteFixture,
  post,
  MissionReplySchema,
} from './coopMissionCreate.harness';

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
const db = () => getSQLiteService().getDatabase();
const review = { kind: 'ReviewHouseRules' } as const;
const edit = (
  view: SharedRulesView,
  commandId = 'rule-1',
  overrides: unknown = { rangedPenaltyPerWound: 0 },
) => ({
  kind: 'SetHouseRules',
  commandId,
  expected: view.editHead,
  selection: { baseId: 'mekstation', baseVersion: 1, overrides },
});
const ack = (view: SharedRulesView) => ({
  kind: 'AcknowledgeHouseRules',
  offerId: view.offerId,
  digest: reviewHouseRules(view.selection).digest,
});
const record = () => {
  const read = readCampaign(fixture.entry.campaignId);
  assert.ok(read.kind === 'ok');
  return read.record;
};
beforeEach(async () => {
  fixture = await openRouteFixture({ pendingRules: true });
});
afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});
async function send(
  body: unknown,
  identity = fixture.host,
  sessionId = fixture.entry.matchId,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id: fixture.entry.campaignId, sessionId },
    headers: {
      host: '127.0.0.1:3639',
      'content-type': 'application/json',
      authorization: 'Bearer ' + identity.wireToken,
    },
  });
  req.body = body;
  const { default: handler } =
    await import('@/pages/api/campaigns/[id]/battle-rules');
  await handler(req, res);
  return { status: res.statusCode, body: res._getJSONData() as unknown };
}
async function view(body: unknown = review, identity = fixture.host) {
  const response = await send(body, identity);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return sharedRulesViewSchema.parse(response.body);
}

it('reads historical shared genesis without admitting it as a rules-bearing solo genesis', () => {
  const { campaignId, host } = fixture.entry;
  const revision = fixture.request.coopCampaign.expectedHead.revision;
  expect(() => readSoloJournalState(db(), campaignId, revision)).toThrow();
  expect(
    readSoloJournalState(db(), campaignId, revision, undefined, {
      scope: 'shared',
    }).journalState,
  ).toEqual(host.getState());
});

it('parses rules only on the host intent and rejects forged effective values', () => {
  const { campaignId, matchId } = fixture.entry;
  const intent = {
    kind: 'SetHouseRules',
    campaignId,
    intentId: 'command-1',
    payload: {
      expected: { kind: 'head', ...fixture.request.coopCampaign.expectedHead },
      selection: {
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    },
  };
  const frame = {
    kind: 'CampaignHostIntent',
    matchId,
    playerId: fixture.host.playerId,
    ts: FIXTURE_AT,
    intent,
  };
  expect(parseCampaignIntent(intent)).toBeNull();
  expect(CampaignHostIntentSchema.safeParse(frame).success).toBe(true);
  expect(
    CampaignHostIntentSchema.safeParse({
      ...frame,
      intent: { ...intent, payload: { ...intent.payload, values: {} } },
    }).success,
  ).toBe(false);
});

it('keeps a missing selection pending and gives the verified GM the only edit head', async () => {
  const before = record();
  const gm = await view();
  expect(gm).toMatchObject({
    editHead: { kind: 'head', ...fixture.request.coopCampaign.expectedHead },
    status: 'unknown',
    reviewed: false,
    offerId: null,
  });
  const guest = await view(review, fixture.guest);
  expect(guest).toEqual({ ...gm, editHead: null });
  expect(Object.keys(guest).sort()).toEqual([
    'awaitingCount',
    'campaignId',
    'editHead',
    'offerId',
    'reviewed',
    'selection',
    'sessionId',
    'status',
  ]);
  expect((await send(edit(gm), fixture.guest)).status).toBe(403);
  const stranger = fixtureIdentity();
  bindCampaignSessionParticipant({
    campaignId: 'other',
    sessionId: fixture.entry.matchId,
    participantId: stranger.playerId,
    seat: 'gm',
    boundAt: FIXTURE_AT,
  });
  expect((await send(review, stranger)).status).toBe(403);
  expect((await send(review, fixture.host, 'wrong-session')).status).toBe(403);
  expect(
    (await send({ ...edit(gm), authorPlayerId: fixture.host.playerId })).status,
  ).toBe(400);
  expect(
    (await send(edit(gm, 'invalid', { rangedPenaltyPerWound: 2 }))).status,
  ).toBe(400);
  expect(record()).toEqual(before);
  expect(await view()).toEqual(gm);
});

it('commits with the host lock, publishes only saved choices and deduplicates after intervening edits', async () => {
  const first = await view();
  const command = edit(first);
  const before = record();
  const saved = await view(command);
  expect(saved.status).toBe('active');
  expect(saved.editHead).toMatchObject({
    revision: fixture.request.coopCampaign.expectedHead.revision + 1,
  });
  expect(saved.selection).toEqual({ ...command.selection, revision: 1 });
  expect(record().version).toBe(before.version + 1);
  expect(record().body.houseRules).toEqual(saved.selection);
  expect(fixture.entry.host.getState().houseRules).toEqual(saved.selection);
  expect((await view(review, fixture.guest)).selection).toEqual(
    saved.selection,
  );
  expect((await send(edit(first, 'stale', {}))).status).toBe(409);
  expect((await send(edit(first, 'rule-1', {}))).status).toBe(409);
  const unchanged = await view(edit(saved, 'unchanged'));
  expect(unchanged.editHead).toEqual(saved.editHead);
  const next = await view(edit(saved, 'next', {}));
  expect(next.selection.revision).toBe(2);
  expect((await view(command)).selection).toEqual(next.selection);
  expect(record().version).toBe(before.version + 2);
  expect(fixture.entry.host.getState().houseRules).toEqual(next.selection);
});

it('rechecks revocation even for a replay of a successful command and does not trust an offline host', async () => {
  const command = edit(await view());
  await view(command);
  const before = record();
  const { campaignId, matchId } = fixture.entry;
  revokeCampaignSessionParticipant({
    campaignId,
    sessionId: matchId,
    participantId: fixture.host.playerId,
    revokedAt: new Date().toISOString(),
  });
  expect((await send(command)).status).toBe(403);
  fixture.entry.close();
  expect((await send(review, fixture.guest)).status).toBe(403);
  expect(record()).toEqual(before);
});

it('rejects a seat revoked while queued behind another host command', async () => {
  const command = edit(await view());
  const before = record();
  const { campaignId, matchId, host } = fixture.entry;
  const adopt = host.adoptSavedCheckpoint;
  jest.spyOn(host, 'adoptSavedCheckpoint').mockImplementationOnce((...args) => {
    revokeCampaignSessionParticipant({
      campaignId,
      sessionId: matchId,
      participantId: fixture.host.playerId,
      revokedAt: new Date().toISOString(),
    });
    return adopt(...args);
  });
  expect((await send(command)).status).toBe(403);
  expect(record()).toEqual(before);
  expect(host.getState()).not.toHaveProperty('houseRules');
});

it('rolls the record, journal and receipt back together on an interrupted save', async () => {
  const current = await view();
  const before = record();
  const command = edit(current);
  db().exec(
    "CREATE TRIGGER fail_rules BEFORE INSERT ON solo_rule_receipts BEGIN SELECT RAISE(ABORT,'test interrupted'); END",
  );
  expect((await send(command)).status).toBeGreaterThanOrEqual(400);
  expect(record()).toEqual(before);
  expect((await view()).editHead).toEqual(current.editHead);
  expect(fixture.entry.host.getState()).not.toHaveProperty('houseRules');
  db().exec('DROP TRIGGER fail_rules');
  expect((await view(command)).selection.revision).toBe(1);
});

it('binds each acknowledgment to its own delivered values and seat, preserving it through unrelated commands only', async () => {
  const gm = await view(edit(await view()));
  const guest = await view(review, fixture.guest);
  expect(gm.offerId).not.toBeNull();
  expect(gm.offerId).not.toBe(guest.offerId);
  expect((await send(ack(gm), fixture.guest)).status).toBe(409);
  expect(
    (await send({ ...ack(guest), digest: 'forgery' }, fixture.guest)).status,
  ).toBe(409);
  expect((await view(ack(gm))).awaitingCount).toBe(1);
  expect((await view(ack(guest), fixture.guest)).awaitingCount).toBe(0);
  expect((await view(ack(guest), fixture.guest)).reviewed).toBe(true);
  const { host, campaignId } = fixture.entry;
  const spend = await host.applyHostIntent({
    kind: 'SpendFunds',
    campaignId,
    intentId: 'other',
    payload: { amount: 1, reason: 'other' },
  });
  expect(spend.ok).toBe(true);
  const unrelated = await view();
  expect(unrelated.editHead).not.toEqual(gm.editHead);
  expect(unrelated.awaitingCount).toBe(0);
  const changed = await view(edit(unrelated, 'new-rules', {}));
  expect(changed.awaitingCount).toBe(2);
  expect((await send(ack(guest), fixture.guest)).status).toBe(409);
  const restored = await view(edit(changed, 'back'));
  expect(restored.awaitingCount).toBe(2);
  expect((await send(ack(gm))).status).toBe(409);
});

it('cannot start a new shared mission before the GM has chosen and members have reviewed the rules', async () => {
  const before = fixture.census();
  expect(await post(fixture.request, fixture.host)).toMatchObject({
    status: 409,
    body: { error: 'COOP_MISSION_RULES_REVIEW_REQUIRED' },
  });
  expect(fixture.census()).toEqual(before);
});

it('blocks an unreviewed launch even for the host', async () => {
  const gm = await view(edit(await view()));
  const before = fixture.census();
  const request = missionRequest(fixture.entry);
  expect((await post(request, fixture.host)).status).toBe(409);
  await view(ack(gm));
  const blocked = await post(request, fixture.host);
  expect(blocked).toMatchObject({
    status: 409,
    body: { error: 'COOP_MISSION_RULES_REVIEW_REQUIRED' },
  });
  expect(fixture.census()).toEqual(before);
});

it('freezes the reviewed selection through creation, recovery and an authenticated retry after another edit', async () => {
  const gm = await view(edit(await view()));
  await view(ack(gm));
  await view(ack(await view(review, fixture.guest)), fixture.guest);
  const input = missionRequest(fixture.entry);
  const request = {
    ...input,
    config: {
      ...input.config,
      optionalRules: ['terrain:clear', 'forest_fire'],
    },
  };
  const before = fixture.census();
  const result = await post(request, fixture.host);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const { matchId } = MissionReplySchema.parse(result.body);
  const meta = await fixture.store.getMatchMeta(matchId);
  const log = await fixture.store.getEvents(matchId);
  const { recorded } = reviewHouseRules(gm.selection);
  expect(meta.config.houseRules).toEqual(recorded);
  expect(log[0]).toMatchObject({
    gameId: matchId,
    payload: {
      replayFidelityVersion: 4,
      turnSequence: 'alternating',
      config: {
        houseRules: recorded,
        optionalRules: request.config.optionalRules,
      },
    },
  });
  const recovered = await rebuildSessionFromEvents(matchId, log, meta);
  expect(recovered.getSession().currentState.rangedRules).toEqual(
    recorded.values,
  );
  const next = await view(edit(await view(), 'changed-later', {}));
  expect(next.selection.revision).toBe(2);
  const retry = await post(request, fixture.host);
  expect(retry).toMatchObject({ status: 201, body: { matchId } });
  expect((await fixture.store.getMatchMeta(matchId)).config.houseRules).toEqual(
    recorded,
  );
  expect(await fixture.store.getEvents(matchId)).toEqual(log);
  expect(fixture.census().matches).toBe(before.matches + 1);
  expect(getMatchHostRegistry().get(matchId)).not.toBeNull();
  expect(
    (
      await post(
        { ...request, config: { ...request.config, optionalRules: [] } },
        fixture.host,
      )
    ).status,
  ).toBe(409);
});

it('rebuilds the last committed rules and unrelated changes from the journal before a GM returns', async () => {
  const gm = await view(edit(await view()));
  await view(ack(gm));
  await view(ack(await view(review, fixture.guest)), fixture.guest);
  const { campaignId, matchId, host } = fixture.entry;
  const spend = await host.applyHostIntent({
    kind: 'SpendFunds',
    campaignId,
    intentId: 'before-reopen',
    payload: { amount: 1, reason: 'before-reopen' },
  });
  assert.ok(spend.ok);
  const before = host.getState();
  const history = await host.getEventLog().getCampaignEvents(0);
  const registry = getCampaignHostRegistry();
  registry.dispose(matchId);
  const reopened = await registry.getOrCreate(matchId);
  assert.ok(reopened);
  expect(reopened.host.getState()).toEqual(before);
  expect(await reopened.host.getEventLog().getCampaignEvents(0)).toEqual(
    history,
  );
  expect(reopened.syncSession.isPaused()).toBe(true);
  const saved = await view();
  expect(saved.selection).toEqual(gm.selection);
  expect(saved.awaitingCount).toBe(0);
  expect((await send(edit(saved, 'paused', {}))).status).toBe(403);
  expect((await post(missionRequest(reopened), fixture.host)).status).toBe(403);
  reopened.syncSession.noteGmConnected();
  acceptFixtureParticipation(reopened, fixture.contributors);
  expect((await post(missionRequest(reopened), fixture.host)).status).toBe(201);
});

it('keeps rules review available after a shared host checkpoint following private history', async () => {
  const gm = await view(edit(await view()));
  const { campaignId, host } = fixture.entry;
  const stamp = {
    campaignId,
    authorPlayerId: fixture.host.playerId,
    ts: FIXTURE_AT,
  };
  const committed = await host._commitEventsForTests([
    {
      ...stamp,
      type: 'ParticipantRemoved',
      scope: 'gm',
      payload: { participantId: 'other-private-id' },
    },
    {
      ...stamp,
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: { state: host.getState() },
    },
  ]);
  expect(committed[1].payload).toMatchObject({
    revision: committed[1].sequence,
  });
  const guest = await view(review, fixture.guest);
  expect(guest.selection).toEqual(gm.selection);
  expect(JSON.stringify(guest)).not.toContain('other-private-id');
});

it('requires the GM and both players to review each change and retains both openings across a second deployment', async () => {
  const second = fixtureIdentity();
  await fixture.close();
  fixture = await openRouteFixture({
    pendingRules: true,
    fieldCommander: second.playerId,
  });
  const { entry, store, guest, host } = fixture;
  const launch = async (missionId: string, gm: SharedRulesView) => {
    const [a, b] = await Promise.all([
      view(review, guest),
      view(review, second),
    ]);
    expect(gm.awaitingCount).toBe(3);
    expect(a.editHead).toBeNull();
    expect(b.editHead).toBeNull();
    expect(a.selection).toEqual(gm.selection);
    expect(b.selection).toEqual(gm.selection);
    expect((await view(ack(gm))).awaitingCount).toBe(2);
    expect((await view(ack(a), guest)).awaitingCount).toBe(1);
    const request = missionRequest(entry, missionId);
    const before = fixture.census();
    expect(await post(request, host)).toMatchObject({
      status: 409,
      body: { code: 'COOP_MISSION_RULES_REVIEW_REQUIRED' },
    });
    expect(fixture.census()).toEqual(before);
    expect((await view(ack(b), second)).awaitingCount).toBe(0);
    const result = await post(request, host);
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const { matchId } = MissionReplySchema.parse(result.body);
    const recorded = reviewHouseRules(gm.selection).recorded;
    const log = await store.getEvents(matchId);
    expect(log[0]).toMatchObject({
      payload: {
        replayFidelityVersion: 4,
        turnSequence: 'alternating',
        config: { houseRules: recorded },
      },
    });
    return { matchId, recorded, log, request };
  };
  const first = await launch('mission-1', await view(edit(await view())));
  acceptFixtureParticipation(entry, fixture.contributors, 'mission-2');
  const next = await launch(
    'mission-2',
    await view(edit(await view(), 'reset', {})),
  );
  expect(first.matchId).not.toBe(next.matchId);
  expect(first.recorded.values.rangedPenaltyPerWound).toBe(0);
  expect(next.recorded.values.rangedPenaltyPerWound).toBe(1);
  expect((await post(first.request, host)).body).toMatchObject({
    matchId: first.matchId,
  });
  for (const { matchId, log, recorded } of [first, next]) {
    const meta = await store.getMatchMeta(matchId);
    const reloaded = await store.getEvents(matchId);
    expect(reloaded).toEqual(log);
    const recovered = await rebuildSessionFromEvents(matchId, reloaded, meta);
    expect(recovered.getSession().config.houseRules).toEqual(recorded);
  }
});
