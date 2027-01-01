/**
 * The authority decides whether a launch may proceed, and with whose forces.
 *
 * The browser has no SQLite and cannot be trusted to judge its own view,
 * so it sends the head it is holding and this route answers. Every row
 * proves one of the three answers the launch can act on: proceed with
 * owned forces, proceed ungated, or refuse with the current head and a
 * recovery action.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  CampaignEventScope,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import handler from '@/api-routes/campaignLaunchAuthorityRoute';
import {
  _setCampaignLaunchProgressionReadersForTests,
  CAMPAIGN_LAUNCH_NOT_CONVERGED,
  evaluateCampaignLaunchProgression,
} from '@/api-routes/campaignLaunchProgressionGate';
import {
  CAMPAIGN_CREATION_MISSION_ID,
  playerSlotPlaceholderId,
} from '@/lib/campaign/authority/campaignCreationCheckpoint';
import { appendCampaignGenesis } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  applyGrantItems,
  issueDeviceGrant,
} from '@/lib/campaign/delivery/__tests__/appliedGrant.test-helpers';
import { fundsEvent } from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { materializeOwnedPlayerForces } from '@/lib/campaign/encounter/campaignOwnedForceMaterialization';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  appendCampaignCommandBatch,
  CAMPAIGN_STREAM_TYPE,
  envelopeOf,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { activateCandidateBranch } from '@/lib/events/journal/EventHistoryActivation';
import { SQLiteEventHistoryArtifactManifestStore } from '@/lib/events/journal/EventHistoryArtifactManifest';
import { createCorrectionCandidateBranch } from '@/lib/events/journal/EventHistoryCandidateBuild';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  branchRecord,
  readers,
  sagaRecord,
} from '@/lib/multiplayer/server/__tests__/campaignProgression.test-helpers';
import {
  acceptFixtureParticipation,
  missionRequest,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { openRouteFixture } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createDurableCampaignProgressionReaders } from '@/lib/multiplayer/server/campaignProgressionReaders.durable';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { claimCampaignSessionForce } from '@/services/campaignPersistence/CampaignSessionForceClaimStore';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getUnitRepository } from '@/services/units/UnitRepository';

import { disjointCampaign } from '../../__tests__/api/campaigns/campaignRouteFixture';
import { mockReqRes } from '../../__tests__/api/nextApiMocks';

jest.mock('@/lib/campaign/encounter/campaignOwnedForceMaterialization', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/encounter/campaignOwnedForceMaterialization')
  >('@/lib/campaign/encounter/campaignOwnedForceMaterialization');
  return {
    ...actual,
    materializeOwnedPlayerForces: jest.fn(actual.materializeOwnedPlayerForces),
  };
});

const NOW = '3025-07-04T00:00:00.000Z';
const SESSION_ID = 'match-1';
const MISSION_ID = 'mission-1';
const PLAYER_1 = 'player-1';
const PLAYER_2 = 'player-2';

function post(id: string, body: unknown, method = 'POST') {
  const { req, res, result } = mockReqRes({ method, query: { id }, body });
  // Without the headers: the evidence files hold the status and body only.
  const answer = {
    get statusCode() {
      return result.statusCode;
    },
    get body() {
      return result.body;
    },
  };
  return { req, res, result: answer };
}

interface IWorld {
  readonly campaign: ICampaign;
  readonly forceIds: readonly string[];
  readonly branchId: string;
  readonly generation: number;
  readonly revision: number;
}

/** Campaign + genesis + backfilled branch + one claimed force per slot. */
async function buildWorld() {
  const campaign = disjointCampaign();
  const unitIds = Array.from(campaign.forces.values()).flatMap(
    (force) => force.unitIds,
  );
  const envelope = buildSerializedCampaign(campaign, 'device-1', 0, {
    campaignId: campaign.id,
    units: unitIds.map((unitId, index) => ({
      unitId,
      unitRef: `catalog-ref-${index}`,
      unitSource: 'canonical' as const,
      unitName: `Unit ${index}`,
      chassisVariant: `V-${index}`,
      pilotId: `pilot-${index}`,
      readiness: 'Ready' as const,
    })),
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  expect(saveCampaign(envelope, 0).kind).toBe('ok');

  const db = getSQLiteService().getDatabase();
  const genesis = await appendCampaignGenesis(
    new SQLiteEventJournal(db, () => NOW),
    () => undefined,
    { envelope, occurredAt: NOW },
  );
  expect(genesis.kind).toBe('genesis-appended');
  const store = new SQLiteEventHistoryBranchStore(db);
  store.backfillGenesisBranches();
  const head = store.requireEffectiveHead({
    streamType: CAMPAIGN_STREAM_TYPE,
    streamId: campaign.id,
  });

  const forceIds = Array.from(campaign.forces.keys()).sort((a, b) =>
    a.localeCompare(b),
  );
  forceIds.slice(0, 2).forEach((forceId, index) => {
    claimCampaignSessionForce({
      campaignId: campaign.id,
      sessionId: SESSION_ID,
      missionId: CAMPAIGN_CREATION_MISSION_ID,
      forceId,
      participantId: playerSlotPlaceholderId(index === 0 ? 1 : 2),
      claimedAt: NOW,
    });
  });

  const world: IWorld = {
    campaign,
    forceIds,
    branchId: head.branchId,
    generation: head.effectiveGeneration,
    revision: 1,
  };
  return world;
}

function bodyFor(world: IWorld, overrides: Record<string, unknown> = {}) {
  return {
    expectedHead: {
      branchId: world.branchId,
      revision: world.revision,
      effectiveGeneration: world.generation,
    },
    missionId: MISSION_ID,
    ...overrides,
  };
}

/**
 * Bind the two tactical seats the convergence clause reads.
 * WHY: force claims are not the retained roster; a missing seat is
 * invisible to the gate and would make the behind row vacuously green.
 */
function bindPlayers(campaignId: string): void {
  for (const participantId of [PLAYER_1, PLAYER_2]) {
    bindCampaignSessionParticipant({
      campaignId,
      sessionId: SESSION_ID,
      participantId,
      seat: 'player',
      boundAt: NOW,
    });
  }
}

describe('POST /api/campaigns/:id/launch-authority', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'launch-authority-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'authority.db') }).initialize();
  });

  afterEach(async () => {
    _setCampaignLaunchProgressionReadersForTests(undefined);
    jest.restoreAllMocks();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('admits a current head with no session and resolves no forces', async () => {
    const world = await buildWorld();
    const { req, res, result } = post(world.campaign.id, bodyFor(world));

    await handler(req, res);

    expect(result.statusCode).toBe(200);
    const body = result.body as { kind: string; head: { branchId: string } };
    // A single-player campaign has no session and therefore no claims;
    // gating it on owned forces would refuse every launch it makes.
    expect(body.kind).toBe('current');
    expect(body.head.branchId).toBe(world.branchId);
  });

  it('refuses a stale revision with the current head and a recovery action', async () => {
    const world = await buildWorld();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, {
        expectedHead: {
          branchId: world.branchId,
          revision: world.revision - 1,
          effectiveGeneration: world.generation,
        },
      }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({
      kind: 'refused',
      code: 'STALE_REVISION',
      resyncAction: 'resync-to-active-head',
    });
    expect(
      (result.body as { activeHead: { revision: number } }).activeHead.revision,
    ).toBe(world.revision);
  });

  it('refuses a branch the stream never had', async () => {
    const world = await buildWorld();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, {
        expectedHead: {
          branchId: 'branch-from-another-world',
          revision: world.revision,
          effectiveGeneration: world.generation,
        },
      }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({ code: 'STALE_BRANCH' });
  });

  it('fields the assigned construction after library deletion and refuses a corrupt copy', async () => {
    const created = getUnitRepository().create({
      chassis: 'Atlas',
      variant: 'AS7-CUSTOM',
      data: {
        chassis: 'Atlas',
        model: 'AS7-CUSTOM',
        unitType: 'BattleMech',
        configuration: 'Biped',
        techBase: 'Inner Sphere',
        rulesLevel: 'Standard',
        era: 'Clan Invasion',
        year: 3051,
        tonnage: 95,
        engine: { type: 'XL', rating: 285 },
        gyro: { type: 'Compact' },
        structure: { type: 'Endo Steel' },
        armor: { type: 'Ferro-Fibrous', allocation: { Head: 9 } },
        equipment: [],
        criticalSlots: { Head: ['Cockpit'] },
      },
    });
    if (!created.success) throw new Error('fixture create failed');
    const world = await buildWorld();
    const read = readCampaign(world.campaign.id);
    if (read.kind !== 'ok') throw new Error(`campaign read was ${read.kind}`);
    const roster = read.record.body.rosterProjection;
    if (!roster) throw new Error('roster projection is missing');
    const resaved = saveCampaign(
      buildSerializedCampaign(world.campaign, 'device-1', 1, {
        ...roster,
        units: roster.units.map((unit) => ({
          ...unit,
          unitSource: 'custom' as const,
          unitRef: created.data.id,
          sourceVersion: 1,
        })),
      }),
      1,
    );
    expect(resaved.kind).toBe('ok');
    expect(getUnitRepository().delete(created.data.id).success).toBe(true);

    const launched = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );
    await handler(launched.req, launched.res);

    expect(launched.result.statusCode).toBe(200);
    const body = launched.result.body as {
      kind: string;
      slots: {
        units: {
          reference: { customization?: { engine: { rating: number } } };
        }[];
      }[];
    };
    expect(body.kind).toBe('materialized');
    expect(
      body.slots.flatMap((slot) =>
        slot.units.map((unit) => unit.reference.customization?.engine.rating),
      ),
    ).toEqual([285, 285]);

    const db = getSQLiteService().getDatabase();
    // Bypass the write-once trigger to simulate on-disk tampering.
    db.exec('DROP TRIGGER campaign_unit_construction_no_update');
    const changed = db
      .prepare(
        `UPDATE campaign_unit_construction SET data = data || ' '
          WHERE campaign_id = ? AND unit_id = ?`,
      )
      .run(world.campaign.id, roster.units[0]?.unitId);
    expect(changed.changes).toBe(1);
    const tampered = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );
    await handler(tampered.req, tampered.res);

    expect(tampered.result.statusCode).toBe(409);
    expect(tampered.result.body).toMatchObject({
      code: 'UNRESOLVED_SLOT_UNIT',
    });
  });

  it('refuses a co-op launch whose force another participant holds', async () => {
    const world = await buildWorld();
    claimCampaignSessionForce({
      campaignId: world.campaign.id,
      sessionId: SESSION_ID,
      missionId: MISSION_ID,
      forceId: world.forceIds[0] ?? '',
      participantId: 'pid_other_player',
      claimedAt: NOW,
    });
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({ code: 'STALE_OWNERSHIP' });
  });

  it('answers no-authoritative-stream for a campaign with no journal', async () => {
    const campaign = buildPopulatedCampaign();
    expect(
      saveCampaign(buildSerializedCampaign(campaign, 'device-1', 0), 0).kind,
    ).toBe('ok');
    const { req, res, result } = post(campaign.id, {
      expectedHead: { branchId: 'root', revision: 0, effectiveGeneration: 1 },
      missionId: MISSION_ID,
    });

    await handler(req, res);

    expect(result.statusCode).toBe(200);
    expect(result.body).toEqual({ kind: 'no-authoritative-stream' });
  });

  it('answers 500 for a journaled campaign whose effective head is missing, never no-authoritative-stream', async () => {
    const world = await buildWorld();
    // Journal events and no effective head: a stream first appended
    // before the first append installed one, and never backfilled.
    getSQLiteService()
      .getDatabase()
      .prepare(
        `DELETE FROM event_history_effective_heads
          WHERE stream_type = ? AND stream_id = ?`,
      )
      .run(CAMPAIGN_STREAM_TYPE, world.campaign.id);
    const materialize = jest.mocked(materializeOwnedPlayerForces);
    materialize.mockClear();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );

    await handler(req, res);

    // OD-launch-head-gate: refused, not answered ungated.
    expect(result.statusCode).toBe(500);
    expect(result.body).toEqual({
      error: `Stream ${CAMPAIGN_STREAM_TYPE}/${world.campaign.id} has no effective branch`,
    });
    expect(materialize).not.toHaveBeenCalled();
  });

  it.each([
    ['no body', undefined],
    ['no expected head', { missionId: MISSION_ID }],
    [
      'a stringly revision',
      {
        expectedHead: {
          branchId: 'root',
          revision: '1',
          effectiveGeneration: 1,
        },
        missionId: MISSION_ID,
      },
    ],
    [
      'no mission id',
      {
        expectedHead: {
          branchId: 'root',
          revision: 1,
          effectiveGeneration: 1,
        },
      },
    ],
  ])('400s a malformed body: %s', async (_label, body) => {
    const world = await buildWorld();
    const { req, res, result } = post(world.campaign.id, body);

    await handler(req, res);

    expect(result.statusCode).toBe(400);
  });

  it('405s a non-POST method', async () => {
    const world = await buildWorld();
    const { req, res, result } = post(world.campaign.id, bodyFor(world), 'GET');

    await handler(req, res);

    expect(result.statusCode).toBe(405);
  });

  it('refuses a launch when a retained participant is behind the head', async () => {
    const world = await buildWorld();
    bindPlayers(world.campaign.id);
    await applyGrantItems(issueDeviceGrant(world.campaign.id, PLAYER_1));
    const materialize = jest.mocked(materializeOwnedPlayerForces);
    materialize.mockClear();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({
      kind: 'refused',
      // Pinned to the literal, not the constant: the lifecycle state machine
      // matches this exact string to keep commands enabled on a refusal, so a
      // drift in the route's vocabulary must fail here rather than move both
      // sides of the comparison together.
      code: 'CAMPAIGN_NOT_CONVERGED',
      clause: 'participants-behind',
      behind: [{ participantId: PLAYER_2, acknowledgedRevision: 0 }],
      requiredRevision: world.revision,
    });
    expect((result.body as { reason: string }).reason).toContain(
      'participants-behind',
    );
    expect(materialize).not.toHaveBeenCalled();
  });

  it('refuses a launch while the effective head is still a candidate', async () => {
    const world = await buildWorld();
    _setCampaignLaunchProgressionReadersForTests(
      readers({
        readEffectiveHead: () => ({
          streamType: 'campaign',
          streamId: world.campaign.id,
          branchId: 'candidate-1',
          effectiveGeneration: 1,
          installedAt: '2026-01-01T00:00:00.000Z',
        }),
        readBranch: () =>
          branchRecord(world.campaign.id, 'candidate-1', 'building'),
      }),
    );
    const materialize = jest.mocked(materializeOwnedPlayerForces);
    materialize.mockClear();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({
      kind: 'refused',
      code: CAMPAIGN_LAUNCH_NOT_CONVERGED,
      clause: 'branch-not-active',
      branchId: 'candidate-1',
      status: 'building',
    });
    expect((result.body as { reason: string }).reason).toContain(
      'branch-not-active',
    );
    expect(materialize).not.toHaveBeenCalled();
  });

  it('refuses a launch while a correction saga is still target-pending', async () => {
    const world = await buildWorld();
    const pending = sagaRecord('target-pending');
    _setCampaignLaunchProgressionReadersForTests(
      readers({ readSagaForCampaign: () => pending }),
    );
    const materialize = jest.mocked(materializeOwnedPlayerForces);
    materialize.mockClear();
    const { req, res, result } = post(
      world.campaign.id,
      bodyFor(world, { sessionId: SESSION_ID }),
    );

    await handler(req, res);

    expect(result.statusCode).toBe(409);
    expect(result.body).toMatchObject({
      kind: 'refused',
      code: CAMPAIGN_LAUNCH_NOT_CONVERGED,
      clause: 'correction-pending',
      sagaKey: {
        matchId: pending.matchId,
        outcomeId: pending.outcomeId,
        outcomeVersion: pending.outcomeVersion,
      },
      state: 'target-pending',
    });
    expect((result.body as { reason: string }).reason).toContain(
      'correction-pending',
    );
    expect(materialize).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'keeps legacy-only creation slots read-only with mission overrides=%s',
    async (override) => {
      const world = await buildWorld();
      // A signed member of another session is not this session's footprint.
      bindCampaignSessionParticipant({
        campaignId: world.campaign.id,
        sessionId: 'another-session',
        participantId: 'another-session-gm',
        seat: 'gm',
        boundAt: NOW,
      });
      const forces = world.forceIds.slice(0, 2);
      expect(forces).toHaveLength(2);
      if (override) {
        forces.reverse();
        forces.forEach((forceId, index) => {
          expect(
            claimCampaignSessionForce({
              campaignId: world.campaign.id,
              sessionId: SESSION_ID,
              missionId: MISSION_ID,
              forceId,
              participantId: playerSlotPlaceholderId(index === 0 ? 1 : 2),
              claimedAt: NOW,
            }).kind,
          ).toBe('claimed');
        });
      }
      const before = durablePreflightCensus();
      const request = post(
        world.campaign.id,
        bodyFor(world, { sessionId: SESSION_ID }),
      );

      await handler(request.req, request.res);

      const after = durablePreflightCensus();
      captureEvidence(`classifier-legacy-${override}`, {
        before,
        after,
        result: request.result,
      });
      expect(after).toEqual(before);
      expect(request.result.statusCode).toBe(200);
      const body = signedResponse.parse(request.result.body);
      expect(body.head).toEqual(bodyFor(world).expectedHead);
      expect(
        body.slots.map(({ slot, forceId, ownerParticipantId }) => ({
          slot,
          forceId,
          ownerParticipantId,
        })),
      ).toEqual(
        forces.map((forceId, index) => ({
          slot: index + 1,
          forceId,
          ownerParticipantId: playerSlotPlaceholderId(index === 0 ? 1 : 2),
        })),
      );
    },
  );

  it('does not pass the gate when the session seats cannot be read', () => {
    getSQLiteService()
      .getDatabase()
      .exec('ALTER TABLE campaign_session_participant RENAME TO unreadable');
    expect(() =>
      evaluateCampaignLaunchProgression({
        campaignId: 'campaign-never-persisted',
        sessionId: SESSION_ID,
        requiredRevision: 1,
        readers: undefined,
      }),
    ).toThrow('campaign_session_participant');
  });

  it('with SQLite uninitialized answers exactly what it answers today', async () => {
    resetSQLiteService();
    expect(getSQLiteService().isInitialized()).toBe(false);
    expect(
      evaluateCampaignLaunchProgression({
        campaignId: 'campaign-never-persisted',
        sessionId: SESSION_ID,
        requiredRevision: 1,
        readers: createDurableCampaignProgressionReaders(),
      }),
    ).toEqual({ ok: true, requiredRevision: 1 });
    const { req, res, result } = post('campaign-never-persisted', {
      expectedHead: { branchId: 'root', revision: 0, effectiveGeneration: 1 },
      missionId: MISSION_ID,
    });

    await handler(req, res);

    expect(result.statusCode).toBe(404);
  });
});

describe('who has caught up over a campaign grant', () => {
  // This seat owns the first force, so an open gate answers with the forces.
  const SEAT = playerSlotPlaceholderId(1);
  let dir: string;
  let world: IWorld;
  let revision: number;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'launch-grants-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'authority.db') }).initialize();
    world = await buildWorld();
    revision = world.revision;
    bindCampaignSessionParticipant({
      campaignId: world.campaign.id,
      sessionId: SESSION_ID,
      participantId: SEAT,
      seat: 'player',
      boundAt: NOW,
    });
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const journal = () =>
    new SQLiteEventJournal<ICampaignJournalEnvelope>(
      getSQLiteService().getDatabase(),
      () => NOW,
    );

  async function append(event: ICampaignEvent): Promise<void> {
    const result = await appendCampaignCommandBatch(journal(), {
      campaignId: world.campaign.id,
      commandId: `command-${world.branchId}-${event.sequence}`,
      branchId: world.branchId,
      events: [event],
      expectedPostStateDigest: null,
    });
    expect(result.kind).toBe('committed');
    revision += 1;
  }

  async function commit(...scopes: CampaignEventScope[]): Promise<void> {
    for (const scope of scopes)
      await append(fundsEvent(world.campaign.id, revision, scope, scope));
  }

  /** Commits the first baseline's full state again, as a checkpoint does. */
  async function commitCheckpoint(): Promise<void> {
    const [genesis] = await journal().readStream({
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: world.campaign.id,
      branchId: world.branchId,
      afterRevision: 0,
      limit: 1,
    });
    if (!genesis) throw new Error('Missing genesis');
    const event = envelopeOf(genesis);
    expect(event.type).toBe('CampaignSnapshotPublished');
    await append({ ...event, sequence: revision });
  }

  async function launch() {
    const request = post(
      world.campaign.id,
      bodyFor({ ...world, revision }, { sessionId: SESSION_ID }),
    );
    await handler(request.req, request.res);
    return request.result;
  }

  const opens = async () =>
    expect(await launch()).toMatchObject({
      statusCode: 200,
      body: { kind: 'materialized' },
    });

  /** The refusal gives no delivery number: it counts what a player may see. */
  const refuses = async () =>
    expect(await launch()).toMatchObject({
      statusCode: 409,
      body: {
        code: 'CAMPAIGN_NOT_CONVERGED',
        clause: 'participants-behind',
        behind: [{ participantId: SEAT, acknowledgedRevision: 0 }],
        requiredRevision: revision,
      },
    });

  it('opens for a player who applied everything they may see', async () => {
    await commit('gm', 'campaign', 'gm', 'gm');
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    expect(await applyGrantItems(grant)).toBe(2);
    expect(revision).toBe(5);
    await opens();
  });

  it('refuses until a visible event is applied, also behind withheld ones', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(grant);
    await opens();
    await commit('gm');
    await opens();
    await commit('campaign', 'gm');
    await refuses();
    await applyGrantItems(grant, 1);
    await refuses();
    await applyGrantItems(grant);
    await opens();
  });

  it('looks past a long run of withheld events', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(grant);
    await commit(...Array<CampaignEventScope>(60).fill('gm'));
    await opens();
  });

  it('counts a checkpoint only for a player it is sent to', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(grant);
    // Nothing was withheld before it, so it is sent.
    await commitCheckpoint();
    await refuses();
    expect(await applyGrantItems(grant)).toBe(2);
    await opens();
    // The state now carries a private event, so it is not sent, whether that
    // event follows the last applied one or came before it.
    await commit('gm');
    await commitCheckpoint();
    await opens();
    await commit('campaign');
    expect(await applyGrantItems(grant)).toBe(3);
    await commitCheckpoint();
    await opens();
  });

  it('sends every checkpoint to a grant with full access', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT, ['gm', 'campaign']);
    await commit('gm', 'player:other');
    await applyGrantItems(grant);
    await opens();
    await commitCheckpoint();
    await refuses();
    await applyGrantItems(grant);
    await opens();
  });

  it('does not let a revoked grant answer for the one that replaced it', async () => {
    await commit('gm', 'campaign', 'campaign');
    const store = new SQLiteCampaignGrantStore(
      getSQLiteService().getDatabase(),
    );
    const wide = issueDeviceGrant(world.campaign.id, SEAT, ['gm', 'campaign']);
    expect(await applyGrantItems(wide)).toBe(revision);
    await opens();
    store.revokeGrant(wide.grantId, new Date().toISOString());
    await refuses();
    const narrow = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(narrow, 1);
    await refuses();
    await applyGrantItems(narrow);
    await opens();
  });

  it('does not let a narrow grant answer for a wider one', async () => {
    const narrow = issueDeviceGrant(world.campaign.id, SEAT);
    const wide = issueDeviceGrant(world.campaign.id, SEAT, ['gm', 'campaign']);
    await applyGrantItems(narrow);
    await refuses();
    await applyGrantItems(wide);
    await opens();
    await commit('gm');
    await refuses();
    await applyGrantItems(wide);
    await opens();
  });

  it('asks for both of two grants that show different events', async () => {
    const shared = issueDeviceGrant(world.campaign.id, SEAT);
    const own = issueDeviceGrant(world.campaign.id, SEAT, ['player:one']);
    await applyGrantItems(shared);
    await commit('player:one');
    await refuses();
    await applyGrantItems(own);
    await opens();
  });

  it('accepts one of two equal grants, whichever the player uses', async () => {
    issueDeviceGrant(world.campaign.id, SEAT);
    const used = issueDeviceGrant(world.campaign.id, SEAT);
    await commit('gm', 'campaign');
    await applyGrantItems(used, 1);
    await refuses();
    await applyGrantItems(used);
    await opens();
  });

  it('does not count an expired grant', async () => {
    const grant = issueDeviceGrant(
      world.campaign.id,
      SEAT,
      ['campaign'],
      '2026-01-02T00:00:00.000Z',
    );
    await applyGrantItems(grant, undefined, '2026-01-01T12:00:00.000Z');
    await refuses();
  });

  it('keeps what a player applied when another grant starts new numbering', async () => {
    await commit('gm', 'campaign');
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(grant);
    issueDeviceGrant(world.campaign.id, 'someone-else');
    await opens();
    await commit('campaign');
    await refuses();
    await applyGrantItems(grant, 2);
    await refuses();
    await applyGrantItems(grant);
    await opens();
  });

  it('asks for a new acknowledgement after a rebaseline', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await applyGrantItems(grant);
    await opens();
    new SQLiteDeliveryEpochStore(
      getSQLiteService().getDatabase(),
      () => NOW,
    ).bumpGeneration(
      world.campaign.id,
      CAMPAIGN_STREAM_TYPE,
      world.campaign.id,
    );
    await refuses();
    await applyGrantItems(grant);
    await opens();
  });

  /** Replaces the history after `baseRevision` with an empty new branch. */
  function replaceBranch(baseRevision: number): void {
    const db = getSQLiteService().getDatabase();
    const stream = {
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: world.campaign.id,
    };
    const branches = new SQLiteEventHistoryBranchStore(db);
    const leases = new SQLiteEventHistoryCorrectionLeaseStore(db, branches, {
      nowMs: () => Date.parse(NOW),
    });
    const head = readEffectiveStreamHead(db, branches, stream);
    const held = leases.acquireCorrectionLease({
      ...stream,
      owner: 'host',
      actor: 'gm',
      reason: 'rewind',
      ttlMs: 60_000,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: world.generation,
    });
    const { branchId } = createCorrectionCandidateBranch(db, leases, {
      ...stream,
      leaseId: held.leaseId,
      owner: held.owner,
      fencingEpoch: held.fencingEpoch,
      createdAt: NOW,
      baseRevision,
    });
    const manifests = new SQLiteEventHistoryArtifactManifestStore(db);
    manifests.sealArtifactManifest(stream, branchId, [], NOW);
    const { effectiveGeneration } = activateCandidateBranch(
      db,
      branches,
      leases,
      manifests,
      {
        stream,
        candidateBranchId: branchId,
        held,
        reason: 'rewind',
        activatedAt: NOW,
      },
    );
    world = { ...world, branchId, generation: effectiveGeneration };
    revision = baseRevision;
  }

  it('does not count events of a replaced branch', async () => {
    const grant = issueDeviceGrant(world.campaign.id, SEAT);
    await commit('campaign', 'gm');
    await applyGrantItems(grant);
    await opens();
    // The new branch holds a visible event where the first one hid its own.
    replaceBranch(2);
    await commit('campaign');
    await refuses();
    // The channel still sends the first branch, so this proves nothing new.
    await applyGrantItems(grant);
    await refuses();
  });

  it('accepts a player the live session has proven, whatever the grant says', async () => {
    await commit('campaign');
    await applyGrantItems(issueDeviceGrant(world.campaign.id, SEAT), 1);
    const gate = (converged?: ReadonlySet<string>) =>
      evaluateCampaignLaunchProgression({
        campaignId: world.campaign.id,
        sessionId: SESSION_ID,
        requiredRevision: revision,
        readers: undefined,
        converged,
      });
    expect(gate(new Set(['someone-else'])).ok).toBe(false);
    expect(gate(new Set([SEAT])).ok).toBe(true);
  });

  it('writes nothing while it decides', async () => {
    const db = getSQLiteService().getDatabase();
    await commit('gm', 'campaign');
    await applyGrantItems(issueDeviceGrant(world.campaign.id, SEAT), 1);
    const changes = db.prepare('SELECT total_changes() AS n').get();
    await refuses();
    expect(db.prepare('SELECT total_changes() AS n').get()).toEqual(changes);
  });
});

const signedResponse = z.object({
  kind: z.literal('materialized'),
  head: z.object({
    branchId: z.string(),
    revision: z.number(),
    effectiveGeneration: z.number(),
  }),
  slots: z.array(
    z.object({
      slot: z.union([z.literal(1), z.literal(2)]),
      forceId: z.string(),
      ownerParticipantId: z.string(),
      units: z.array(
        z.object({
          reference: z.object({ unitId: z.string(), unitRef: z.string() }),
          pilotRef: z.string().optional(),
        }),
      ),
    }),
  ),
});

async function signedWorld(
  hostChoice: 'deploy' | 'command-hq' = 'deploy',
  guestChoice: 'deploy' | 'command-hq' = 'deploy',
  cursors = true,
) {
  const fixture = await openRouteFixture();
  try {
    let entry = fixture.entry;
    if (hostChoice === 'command-hq' || guestChoice === 'command-hq') {
      const registry = getCampaignHostRegistry();
      registry.dispose(entry.matchId);
      const rebuilt = await registry.getOrCreate(entry.matchId);
      if (!rebuilt) throw new Error('Campaign host did not rebuild');
      entry = rebuilt;
      await acceptFixtureParticipation(
        entry,
        fixture.contributors.map((row) => ({
          ...row,
          choice:
            row.playerId === fixture.host.playerId ? hostChoice : guestChoice,
        })),
      );
    }
    // The picks above are events, so the head has moved since the request.
    const mission = {
      ...fixture.request.coopCampaign,
      expectedHead: missionRequest(entry).coopCampaign.expectedHead,
    };
    for (const identity of cursors ? [fixture.host, fixture.guest] : []) {
      await applyGrantItems(
        issueDeviceGrant(mission.campaignId, identity.playerId),
      );
    }
    return { ...fixture, entry, mission };
  } catch (error) {
    await fixture.close();
    throw error;
  }
}

async function callSignedPreflight(
  world: Awaited<ReturnType<typeof signedWorld>>,
  overrides: Record<string, unknown> = {},
) {
  const request = post(world.mission.campaignId, {
    missionId: world.mission.missionId,
    sessionId: world.mission.sessionId,
    expectedHead: world.mission.expectedHead,
    ...overrides,
  });
  await handler(request.req, request.res);
  return request.result;
}

function durablePreflightCensus() {
  const db = getSQLiteService().getDatabase();
  return {
    changes: db.prepare('SELECT total_changes() AS n').get(),
    tables: Object.fromEntries(
      [
        'campaigns',
        'event_journal_events',
        'event_journal_batches',
        'campaign_session_force_claim',
        'campaign_session_participant',
        'campaign_participant_cursor',
      ].map((table) => [
        table,
        db
          .prepare(`SELECT * FROM ${table}`)
          .all()
          .map((row) => JSON.stringify(row))
          .sort(),
      ]),
    ),
    registrySize: getCampaignHostRegistry().size(),
  };
}

/** Writes `value` to `<stem>.json` when P2A_EVIDENCE_DIR is set. */
function captureEvidence(stem: string, value: unknown) {
  const dir = process.env.P2A_EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `${stem}.json`),
    JSON.stringify(value, null, 2),
    { flag: 'wx' },
  );
}

describe('launch preflight with real signed campaign claims (P2A)', () => {
  // A browser acknowledges to the live session, which writes no cursor row.
  it('launches once the connected guest has acknowledged every event', async () => {
    const world = await signedWorld('command-hq', 'deploy', false);
    try {
      const { syncSession, host } = world.entry;
      const guestId = world.guest.playerId;
      const unseen = await callSignedPreflight(world);
      expect(unseen.statusCode).toBe(409);
      expect(unseen.body).toMatchObject({
        code: 'CAMPAIGN_NOT_CONVERGED',
        behind: [{ participantId: guestId }],
      });

      syncSession.noteGmConnected();
      const joined = await syncSession.joinMember(() => undefined, guestId);
      expect(joined.ok).toBe(true);
      expect(await callSignedPreflight(world)).toMatchObject({
        statusCode: 200,
      });

      // The next pick reaches the guest, who has not acknowledged it yet.
      await acceptFixtureParticipation(world.entry, world.contributors);
      const expectedHead = missionRequest(world.entry).coopCampaign
        .expectedHead;
      joined.disconnect();
      const behind = await callSignedPreflight(world, { expectedHead });
      expect(behind.body).toMatchObject({
        code: 'CAMPAIGN_NOT_CONVERGED',
        behind: [{ participantId: guestId }],
      });

      const head = (await host.getEventLog().nextSequence()) - 1;
      expect(syncSession.noteParticipantAcknowledged(guestId, head)).toBe(
        'applied',
      );
      expect(await callSignedPreflight(world, { expectedHead })).toMatchObject({
        statusCode: 200,
      });
    } finally {
      await world.close();
    }
  });

  it('launches on what the live session has proven over a grant left behind', async () => {
    const world = await signedWorld('deploy', 'deploy', false);
    try {
      const { campaignId } = world.mission;
      const guestId = world.guest.playerId;
      const grant = issueDeviceGrant(campaignId, guestId);
      await applyGrantItems(grant, 1);
      expect((await callSignedPreflight(world)).body).toMatchObject({
        code: 'CAMPAIGN_NOT_CONVERGED',
        behind: [{ participantId: guestId }],
      });
      world.entry.syncSession.noteGmConnected();
      const joined = await world.entry.syncSession.joinMember(
        () => undefined,
        guestId,
      );
      expect(joined.ok).toBe(true);
      expect(await callSignedPreflight(world)).toMatchObject({
        statusCode: 200,
      });
    } finally {
      await world.close();
    }
  });

  it.each([
    { host: 'missing', revoked: 'none', missionPlaceholders: false },
    { host: 'missing', revoked: 'guest', missionPlaceholders: false },
    { host: 'missing', revoked: 'host', missionPlaceholders: false },
    { host: 'missing', revoked: 'all', missionPlaceholders: false },
    { host: 'missing', revoked: 'none', missionPlaceholders: true },
    { host: 'closed', revoked: 'none', missionPlaceholders: false },
  ])(
    'refuses a signed session without a live host: host=$host revoked=$revoked missionPlaceholders=$missionPlaceholders',
    async ({ host, revoked, missionPlaceholders }) => {
      const world = await signedWorld();
      try {
        const db = getSQLiteService().getDatabase();
        const { campaignId, sessionId, missionId } = world.mission;
        const registry = getCampaignHostRegistry();
        if (host === 'closed') world.entry.host.close();
        if (host === 'missing') registry.dispose(sessionId);
        const creationClaims = db
          .prepare(
            'SELECT force_id, participant_id FROM campaign_session_force_claim WHERE campaign_id = ? AND session_id = ? AND mission_id = ? ORDER BY force_id',
          )
          .all(campaignId, sessionId, CAMPAIGN_CREATION_MISSION_ID);
        expect(creationClaims).toEqual([
          {
            force_id: 'force-guest',
            participant_id: playerSlotPlaceholderId(1),
          },
          {
            force_id: 'force-host',
            participant_id: playerSlotPlaceholderId(2),
          },
        ]);
        if (missionPlaceholders) {
          ['force-guest', 'force-host'].forEach((forceId, index) => {
            expect(
              claimCampaignSessionForce({
                campaignId,
                sessionId,
                missionId,
                forceId,
                participantId: playerSlotPlaceholderId(index === 0 ? 1 : 2),
                claimedAt: NOW,
              }).kind,
            ).toBe('claimed');
          });
        }
        for (const [role, identity] of [
          ['host', world.host],
          ['guest', world.guest],
        ] as const) {
          if (revoked === 'all' || revoked === role) {
            expect(
              revokeCampaignSessionParticipant({
                campaignId,
                sessionId,
                participantId: identity.playerId,
                revokedAt: NOW,
              }),
            ).toBe(true);
          }
        }
        expect(
          db
            .prepare(
              'SELECT participant_id FROM campaign_session_participant WHERE campaign_id = ? AND session_id = ? ORDER BY participant_id',
            )
            .all(campaignId, sessionId),
        ).toEqual(
          [world.host.playerId, world.guest.playerId]
            .sort()
            .map((participant_id) => ({ participant_id })),
        );
        const before = {
          ...durablePreflightCensus(),
          multiplayer: world.census(),
        };
        expect(before.multiplayer).toEqual({
          matches: 1,
          events: 0,
          receipts: 0,
        });

        const result = await callSignedPreflight(world);

        const after = {
          ...durablePreflightCensus(),
          multiplayer: world.census(),
        };
        captureEvidence(
          `classifier-${host}-${revoked}-${missionPlaceholders}`,
          {
            before,
            after,
            result,
          },
        );
        expect(after).toEqual(before);
        expect(result.statusCode).toBe(409);
        expect(result.body).toMatchObject({
          kind: 'refused',
          code: 'STALE_OWNERSHIP',
          activeHead: world.mission.expectedHead,
        });
        expect(result.body).not.toHaveProperty('slots');
      } finally {
        await world.close();
      }
    },
  );
  it.each([
    { hostChoice: 'deploy' as const, placeholders: true },
    { hostChoice: 'deploy' as const, placeholders: false },
    { hostChoice: 'command-hq' as const, placeholders: true },
    { hostChoice: 'command-hq' as const, placeholders: false },
  ])(
    'admits $hostChoice / guest deploy with placeholders=$placeholders',
    async ({ hostChoice, placeholders }) => {
      const world = await signedWorld(hostChoice);
      try {
        if (!placeholders) {
          getSQLiteService()
            .getDatabase()
            .prepare(
              `DELETE FROM campaign_session_force_claim
           WHERE campaign_id = ? AND session_id = ? AND mission_id = ?`,
            )
            .run(
              world.mission.campaignId,
              world.mission.sessionId,
              CAMPAIGN_CREATION_MISSION_ID,
            );
        }
        const before = world.census();

        const result = await callSignedPreflight(world);

        const after = world.census();
        expect(after).toEqual(before);
        captureEvidence(`${hostChoice}-${placeholders}`, {
          result,
          before,
          after,
        });
        expect(result.statusCode).toBe(200);
        const body = signedResponse.parse(result.body);
        expect(body.head).toEqual(world.mission.expectedHead);
        const expected = [
          ...(hostChoice === 'deploy'
            ? [
                {
                  owner: world.host.playerId,
                  force: 'force-host',
                  unit: 'unit-host',
                  ref: 'atlas-as7-d',
                },
              ]
            : []),
          {
            owner: world.guest.playerId,
            force: 'force-guest',
            unit: 'unit-guest',
            ref: 'marauder-mad-3r',
          },
        ].sort((a, b) => a.owner.localeCompare(b.owner));
        expect(
          body.slots.map((slot) => ({
            slot: slot.slot,
            owner: slot.ownerParticipantId,
            force: slot.forceId,
            units: slot.units.map((unit) => ({
              id: unit.reference.unitId,
              ref: unit.reference.unitRef,
            })),
          })),
        ).toEqual(
          expected.map((row, index) => ({
            slot: index + 1,
            owner: row.owner,
            force: row.force,
            units: [{ id: row.unit, ref: row.ref }],
          })),
        );
      } finally {
        await world.close();
      }
    },
  );

  it('refuses zero deployed forces through real accepted HQ choices', async () => {
    const world = await signedWorld('command-hq', 'command-hq');
    try {
      const before = world.census();

      const result = await callSignedPreflight(world);

      expect(result).toMatchObject({
        statusCode: 409,
        body: { kind: 'refused', code: 'UNOWNED_SLOT' },
      });
      expect(world.census()).toEqual(before);
    } finally {
      await world.close();
    }
  });

  it('keeps repeated reads and parallel caller requests side-effect free', async () => {
    const world = await signedWorld();
    try {
      const before = world.census();
      const db = getSQLiteService().getDatabase();
      const changes = db.prepare('SELECT total_changes() AS n').get();

      const results = await Promise.all([
        Promise.resolve().then(() => callSignedPreflight(world)),
        Promise.resolve().then(() => callSignedPreflight(world)),
      ]);

      for (const result of results) {
        expect(result.statusCode).toBe(200);
        const body = signedResponse.parse(result.body);
        expect(body.head).toEqual(world.mission.expectedHead);
        expect(
          body.slots.map((slot) => slot.ownerParticipantId).sort(),
        ).toEqual([world.host.playerId, world.guest.playerId].sort());
      }
      expect(world.census()).toEqual(before);
      expect(db.prepare('SELECT total_changes() AS n').get()).toEqual(changes);
    } finally {
      await world.close();
    }
  });

  it('still knows who brings which force after a cold registry rebuild', async () => {
    const world = await signedWorld();
    try {
      const registry = getCampaignHostRegistry();
      registry.dispose(world.entry.matchId);
      const rebuilt = await registry.getOrCreate(world.entry.matchId);
      if (!rebuilt) throw new Error('Missing rebuilt host');
      const before = world.census();

      const result = await callSignedPreflight(world);

      expect(result.statusCode).toBe(200);
      expect(
        signedResponse
          .parse(result.body)
          .slots.map((slot) => slot.ownerParticipantId)
          .sort(),
      ).toEqual([world.host.playerId, world.guest.playerId].sort());
      expect(world.census()).toEqual(before);
    } finally {
      await world.close();
    }
  });

  const invalidStates: readonly {
    name: string;
    change: (
      world: Awaited<ReturnType<typeof signedWorld>>,
    ) => void | Promise<void>;
    code: string;
  }[] = [
    {
      name: 'revoked contributor',
      code: 'STALE_OWNERSHIP',
      change: (world) => {
        expect(
          revokeCampaignSessionParticipant({
            campaignId: world.mission.campaignId,
            sessionId: world.mission.sessionId,
            participantId: world.guest.playerId,
            revokedAt: NOW,
          }),
        ).toBe(true);
      },
    },
    {
      name: 'nonmember contributor',
      code: 'STALE_OWNERSHIP',
      change: (world) => {
        getSQLiteService()
          .getDatabase()
          .prepare(
            'DELETE FROM campaign_session_participant WHERE campaign_id = ? AND session_id = ? AND participant_id = ?',
          )
          .run(
            world.mission.campaignId,
            world.mission.sessionId,
            world.guest.playerId,
          );
      },
    },
    {
      name: 'behind participant',
      code: 'CAMPAIGN_NOT_CONVERGED',
      change: (world) => {
        getSQLiteService()
          .getDatabase()
          .prepare(
            'DELETE FROM campaign_participant_cursor WHERE campaign_id = ? AND participant_id = ?',
          )
          .run(world.mission.campaignId, world.guest.playerId);
      },
    },
    {
      name: 'unresolved durable roster',
      code: 'UNRESOLVED_SLOT_UNIT',
      change: (world) => {
        const read = readCampaign(world.mission.campaignId);
        if (read.kind !== 'ok' || !read.record.body.rosterProjection)
          throw new Error('Missing persisted roster');
        const record = read.record;
        expect(
          saveCampaign(
            {
              ...record,
              body: {
                ...record.body,
                rosterProjection: {
                  ...read.record.body.rosterProjection,
                  units: [],
                },
              },
            },
            record.version,
          ).kind,
        ).toBe('ok');
      },
    },
  ];
  it.each(invalidStates)(
    'refuses $name without a write or legacy fallback',
    async ({ change, code }) => {
      const world = await signedWorld();
      try {
        await change(world);
        const before = world.census();
        const db = getSQLiteService().getDatabase();
        const changes = db.prepare('SELECT total_changes() AS n').get();
        const registrySize = getCampaignHostRegistry().size();

        const result = await callSignedPreflight(world);

        expect(result).toMatchObject({
          statusCode: 409,
          body: { kind: 'refused', code },
        });
        expect(world.census()).toEqual(before);
        expect(db.prepare('SELECT total_changes() AS n').get()).toEqual(
          changes,
        );
        expect(getCampaignHostRegistry().size()).toBe(registrySize);
      } finally {
        await world.close();
      }
    },
  );

  it.each(['revision', 'branchId', 'effectiveGeneration'] as const)(
    'preserves the signed-session stale %s refusal',
    async (field) => {
      const world = await signedWorld();
      try {
        const expectedHead = {
          ...world.mission.expectedHead,
          [field]: field === 'branchId' ? 'foreign-branch' : 0,
        };
        const code = {
          revision: 'STALE_REVISION',
          branchId: 'STALE_BRANCH',
          effectiveGeneration: 'STALE_GENERATION',
        }[field];
        const before = world.census();

        const result = await callSignedPreflight(world, { expectedHead });

        expect(result).toMatchObject({
          statusCode: 409,
          body: {
            kind: 'refused',
            code,
            activeHead: world.mission.expectedHead,
          },
        });
        expect(world.census()).toEqual(before);
      } finally {
        await world.close();
      }
    },
  );

  it.each(['ownerParticipantId', 'playerId', 'slot', 'contributions'])(
    'rejects browser-provided %s authority',
    async (field) => {
      const world = await signedWorld();
      try {
        const before = world.census();

        const result = await callSignedPreflight(world, {
          [field]: 'forged-owner',
        });

        expect(result.statusCode).toBe(400);
        expect(world.census()).toEqual(before);
      } finally {
        await world.close();
      }
    },
  );

  it('refuses an unknown mission without adopting any creation placeholder', async () => {
    const world = await signedWorld();
    try {
      const before = world.census();

      const result = await callSignedPreflight(world, {
        missionId: 'unknown-mission',
      });

      expect(result).toMatchObject({
        statusCode: 409,
        body: { kind: 'refused', code: 'STALE_OWNERSHIP' },
      });
      expect(world.census()).toEqual(before);
    } finally {
      await world.close();
    }
  });
});
