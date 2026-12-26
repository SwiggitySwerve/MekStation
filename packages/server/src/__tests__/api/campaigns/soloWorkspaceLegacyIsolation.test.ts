/**
 * Legacy routes never touch an enrolled solo workspace (Phase 4 isolation).
 *
 * An app workspace (`enrollSoloWorkspace`) is owned by its solo route. The
 * legacy adopt, share-grant and force-assignment endpoints must refuse it
 * without exposing the stored record, minting access, or attaching,
 * moving or editing a protected roster link. Headless Phase 3 solo
 * campaigns (an owner binding without a workspace) keep their behaviour.
 *
 * Real SQLite, real handlers, no service mocks.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  createSoloPilot,
  defaults,
  setupSolo,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { commitSoloAction } from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import grantsHandler from '@/pages/api/campaigns/[id]/grants';
import forceHandler from '@/pages/api/forces/[id]';
import cloneHandler from '@/pages/api/forces/[id]/clone';
import assignmentHandler from '@/pages/api/forces/assignments/[id]';
import swapHandler from '@/pages/api/forces/assignments/swap';
import forcesHandler from '@/pages/api/forces/index';
import pilotHandler from '@/pages/api/pilots/[id]';
import gunneryHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import pilotingHandler from '@/pages/api/pilots/[id]/improve-piloting';
import abilityHandler from '@/pages/api/pilots/[id]/purchase-ability';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';
import { GameSide } from '@/types/gameplay';

import { disjointCampaign } from './campaignRouteFixture';

/** Runs inside the adopt route's await, to model a racing enrollment. */
const mockDuringAdoption: { hook?: () => void } = {};
jest.mock('@/lib/campaign/authority/campaignLegacyAdoption', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/authority/campaignLegacyAdoption',
  );
  return {
    ...actual,
    maybeAdoptLegacyCampaign: async (input: unknown) => {
      mockDuringAdoption.hook?.();
      return actual.maybeAdoptLegacyCampaign(input);
    },
  };
});

withSoloDatabase();
afterEach(() => {
  mockDuringAdoption.hook = undefined;
});

const SOLO = 'solo-isolated';
const REFUSAL = 'Open this campaign in solo operations.';

type Route = (req: NextApiRequest, res: NextApiResponse) => unknown;

async function call(
  route: Route,
  method: RequestMethod,
  query: Record<string, string>,
  body?: Body,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query,
    body,
  });
  await route(req, res);
  const data = res._getData();
  return { status: res._getStatusCode(), json: data ? JSON.parse(data) : {} };
}

function enroll(campaignId = SOLO): void {
  enrollSoloWorkspace(freshAccess(campaignId), twoUnitCompany(), 'snapshot');
}

/** A browser copy with disjoint forces, so the projection accepts it. */
function legacyEnvelope(campaignId: string): SerializedCampaign {
  return buildSerializedCampaign(
    disjointCampaign(campaignId),
    'device-legacy',
    0,
  );
}

/** A Phase 3 headless solo campaign: an owner binding, no app workspace. */
function headless(campaignId: string): void {
  createSoloCampaign(legacyEnvelope(campaignId), 'snapshot', defaults);
}

function stored(campaignId: string): SerializedCampaign {
  const read = readCampaign(campaignId);
  if (read.kind !== 'ok') throw new Error(`no record for ${campaignId}`);
  return read.record;
}

describe('adopt', () => {
  it('refuses an enrolled workspace without returning its record', async () => {
    enroll();
    const before = JSON.stringify(stored(SOLO));
    const result = await call(
      adoptHandler,
      'POST',
      { id: SOLO },
      { envelope: stored(SOLO) },
    );
    expect(result.status).toBe(403);
    expect(result.json).toEqual({ error: REFUSAL });
    expect(JSON.stringify(stored(SOLO))).toBe(before);
  });

  it('refuses an enrollment that wins the race while adoption awaits', async () => {
    const id = 'solo-racing';
    mockDuringAdoption.hook = () => enroll(id);
    const result = await call(
      adoptHandler,
      'POST',
      { id },
      { envelope: legacyEnvelope(id) },
    );
    expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    expect(stored(id).body.name).toBe('Red Thunder');
  });

  it('keeps the ordinary conflict for a legacy record and a headless solo campaign', async () => {
    const legacy = legacyEnvelope('legacy-held');
    expect(saveCampaign(legacy, 0).kind).toBe('ok');
    const conflict = await call(
      adoptHandler,
      'POST',
      { id: 'legacy-held' },
      { envelope: legacy },
    );
    expect(conflict.status).toBe(409);
    expect(conflict.json).toMatchObject({
      kind: 'refused',
      current: { campaignId: 'legacy-held' },
    });

    headless('headless-held');
    const phase3 = await call(
      adoptHandler,
      'POST',
      { id: 'headless-held' },
      { envelope: legacyEnvelope('headless-held') },
    );
    expect(phase3.status).toBe(409);
    expect(phase3.json).toMatchObject({
      current: { campaignId: 'headless-held' },
    });
  });
});

describe('share grants', () => {
  const issueBody = {
    participantId: 'intruder',
    issuerPublicKey: 'dGVzdC1wdWJsaWMta2V5LWJhc2U2NA==',
    scopes: ['campaign'],
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
  const grants = () =>
    new SQLiteCampaignGrantStore(getSQLiteService().getDatabase());

  it('refuses list, issue and revoke on an enrolled workspace', async () => {
    enroll();
    const stale = grants().issueGrant({
      campaignId: SOLO,
      ...issueBody,
      issuedAt: '2026-12-01T00:00:00.000Z',
    });
    const refusal = { reason: 'solo-workspace' };

    const listed = await call(grantsHandler, 'GET', { id: SOLO });
    expect(listed.status).toBe(403);
    expect(listed.json).toMatchObject(refusal);

    const issued = await call(grantsHandler, 'POST', { id: SOLO }, issueBody);
    expect(issued.status).toBe(403);
    expect(issued.json).toMatchObject(refusal);

    const revoked = await call(grantsHandler, 'DELETE', {
      id: SOLO,
      grantId: stale.grantId,
    });
    expect(revoked.status).toBe(403);
    expect(revoked.json).toMatchObject(refusal);

    expect(grants().listGrants(SOLO)).toEqual([stale]);
  });

  it('keeps sharing for a headless solo campaign', async () => {
    headless('headless-share');
    const issued = await call(
      grantsHandler,
      'POST',
      { id: 'headless-share' },
      issueBody,
    );
    expect(issued.status).toBe(201);
    const listed = await call(grantsHandler, 'GET', { id: 'headless-share' });
    expect(listed.status).toBe(200);
  });
});

describe('force assignments', () => {
  function slots(name: string): string[] {
    const repository = getForceRepository();
    const created = repository.createForce({
      name,
      forceType: ForceType.Lance,
    });
    if (!created.success || !created.id) throw new Error(created.error);
    return repository.getForceById(created.id)!.assignments.map((a) => a.id);
  }
  function row(assignmentId: string) {
    return getSQLiteService()
      .getDatabase()
      .prepare(
        'SELECT force_id, unit_id, roster_unit_id, campaign_id, position FROM force_assignments WHERE id = ?',
      )
      .get(assignmentId) as Record<string, string | null>;
  }
  /** The internal materialization path, not a public route. */
  function protectedSlot(): { forceId: string; assignmentId: string } {
    const [assignmentId] = slots('Solo deployment');
    const linked = getForceRepository().updateAssignment(assignmentId, {
      unitId: 'atlas-as7-d',
      rosterUnitId: 'alpha',
      campaignId: SOLO,
    });
    expect(linked.success).toBe(true);
    return { forceId: row(assignmentId).force_id!, assignmentId };
  }

  it('refuses a PUT that links to an enrolled workspace roster', async () => {
    enroll();
    const [plain] = slots('Legacy lance');
    const before = row(plain);
    for (const body of [
      { unitId: 'atlas-as7-d', rosterUnitId: 'alpha', campaignId: SOLO },
      {
        pilotId: 'any',
        unitId: 'atlas-as7-d',
        rosterUnitId: 'alpha',
        campaignId: SOLO,
      },
    ]) {
      const result = await call(assignmentHandler, 'PUT', { id: plain }, body);
      expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    }
    expect(row(plain)).toEqual(before);
  });

  it('refuses a new force with a unit that links to an enrolled workspace roster', async () => {
    enroll();
    const before = getForceRepository().getAllForces();
    const result = await call(
      forcesHandler,
      'POST',
      {},
      {
        name: 'Legacy lance',
        forceType: ForceType.Lance,
        units: [
          { unitId: 'locust-lct-1v' },
          { unitId: 'atlas-as7-d', rosterUnitId: 'alpha', campaignId: SOLO },
        ],
      },
    );
    expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    expect(getForceRepository().getAllForces()).toEqual(before);
  });

  it('refuses PUT and DELETE on an assignment that already holds a protected link', async () => {
    enroll();
    const { assignmentId } = protectedSlot();
    const before = row(assignmentId);
    for (const body of [
      { unitId: 'locust-lct-1v' },
      { unitId: 'locust-lct-1v', rosterUnitId: 'bravo' },
      { position: ForcePosition.Commander },
    ]) {
      const result = await call(
        assignmentHandler,
        'PUT',
        { id: assignmentId },
        body,
      );
      expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    }
    const cleared = await call(assignmentHandler, 'DELETE', {
      id: assignmentId,
    });
    expect(cleared).toEqual({ status: 403, json: { error: REFUSAL } });
    expect(row(assignmentId)).toEqual(before);
  });

  it('refuses a swap that would move a protected link', async () => {
    enroll();
    const { assignmentId } = protectedSlot();
    const [plain] = slots('Legacy lance');
    const before = [row(assignmentId), row(plain)];
    for (const body of [
      { assignmentId1: plain, assignmentId2: assignmentId },
      { assignmentId1: assignmentId, assignmentId2: plain },
    ]) {
      const result = await call(swapHandler, 'POST', {}, body);
      expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    }
    expect([row(assignmentId), row(plain)]).toEqual(before);
  });

  it('refuses a clone that would copy a protected link', async () => {
    enroll();
    const { forceId } = protectedSlot();
    const forces = getForceRepository().getAllForces().length;
    const result = await call(
      cloneHandler,
      'POST',
      { id: forceId },
      { newName: 'Copy' },
    );
    expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    expect(getForceRepository().getAllForces()).toHaveLength(forces);
  });

  /** The force row and every assignment row, to prove nothing moved. */
  function forceRows(forceId: string) {
    const db = getSQLiteService().getDatabase();
    return {
      force: db.prepare('SELECT * FROM forces WHERE id = ?').get(forceId),
      assignments: db
        .prepare(
          'SELECT * FROM force_assignments WHERE force_id = ? ORDER BY id',
        )
        .all(forceId),
    };
  }

  it('refuses PATCH and DELETE on a force holding a protected link', async () => {
    enroll();
    const { forceId } = protectedSlot();
    const before = forceRows(forceId);
    for (const body of [
      { name: 'Renamed' },
      { status: ForceStatus.Disbanded },
      { description: 'edited' },
    ]) {
      const result = await call(forceHandler, 'PATCH', { id: forceId }, body);
      expect(result).toEqual({ status: 403, json: { error: REFUSAL } });
    }
    const deleted = await call(forceHandler, 'DELETE', { id: forceId });
    expect(deleted).toEqual({ status: 403, json: { error: REFUSAL } });
    expect(forceRows(forceId)).toEqual(before);

    const read = await call(forceHandler, 'GET', { id: forceId });
    expect(read.status).toBe(200);
  });

  it('keeps force PATCH and DELETE for regular and headless Phase 3 forces', async () => {
    enroll();
    headless('headless-force');
    const [plain] = slots('Legacy lance');
    const [linked] = slots('Headless lance');
    expect(
      getForceRepository().updateAssignment(linked, {
        unitId: 'atlas-as7-d',
        rosterUnitId: 'alpha',
        campaignId: 'headless-force',
      }).success,
    ).toBe(true);
    for (const forceId of [row(plain).force_id!, row(linked).force_id!]) {
      const renamed = await call(
        forceHandler,
        'PATCH',
        { id: forceId },
        { name: 'Renamed' },
      );
      expect(renamed.status).toBe(200);
      expect(renamed.json).toMatchObject({ force: { name: 'Renamed' } });
      const deleted = await call(forceHandler, 'DELETE', { id: forceId });
      expect(deleted.status).toBe(200);
      expect(forceRows(forceId)).toEqual({ force: undefined, assignments: [] });
    }
  });

  it('keeps legacy and headless Phase 3 links editable', async () => {
    enroll();
    expect(saveCampaign(legacyEnvelope('legacy-roster'), 0).kind).toBe('ok');
    headless('headless-roster');
    const [first, second] = slots('Legacy lance');
    for (const [assignmentId, campaignId] of [
      [first, 'legacy-roster'],
      [second, 'headless-roster'],
    ]) {
      const linked = await call(
        assignmentHandler,
        'PUT',
        { id: assignmentId },
        { unitId: 'atlas-as7-d', rosterUnitId: 'alpha', campaignId },
      );
      expect(linked.status).toBe(200);
      expect(row(assignmentId).campaign_id).toBe(campaignId);
    }
    const swapped = await call(
      swapHandler,
      'POST',
      {},
      { assignmentId1: first, assignmentId2: second },
    );
    expect(swapped.status).toBe(200);
    expect(row(first).campaign_id).toBe('headless-roster');
    const repositioned = await call(
      assignmentHandler,
      'PUT',
      { id: first },
      { position: ForcePosition.Commander },
    );
    expect(repositioned.status).toBe(200);
    const cleared = await call(assignmentHandler, 'DELETE', { id: second });
    expect(cleared.status).toBe(200);
    expect(row(second).campaign_id).toBeNull();
    const forceId = row(first).force_id!;
    const cloned = await call(
      cloneHandler,
      'POST',
      { id: forceId },
      { newName: 'Copy' },
    );
    expect(cloned.status).toBe(201);
  });
});

describe('pilots', () => {
  const pilots = () => getPilotRepository();
  /** Sub-routes also carry their own `success: false`. */
  const refused = {
    status: 403,
    json: expect.objectContaining({ error: REFUSAL }),
  };

  /** Every public pilot write, one request each. */
  const writes = (matchId: string) =>
    [
      [
        pilotHandler,
        'PUT',
        {
          battleRecords: [
            {
              matchId,
              campaignId: SOLO,
              contractId: null,
              scenarioId: null,
              appliedOn: '3025-01-01',
              kills: 9,
              damageDealt: 0,
              damageReceived: 0,
              survived: true,
              result: 'victory',
            },
          ],
        },
      ],
      [pilotHandler, 'PUT', { name: 'Renamed' }],
      [gunneryHandler, 'POST', undefined],
      [pilotingHandler, 'POST', undefined],
      [abilityHandler, 'POST', { spaId: 'iron_man' }],
      [abilityHandler, 'DELETE', { spaId: 'iron_man' }],
      [pilotHandler, 'DELETE', undefined],
    ] as const;

  async function attempt(pilotId: string, matchId: string) {
    const results = [];
    for (const [route, method, body] of writes(matchId))
      results.push(
        await call(route as Route, method, { id: pilotId }, body as Body),
      );
    return results;
  }

  /** An enrolled campaign whose only battle has ended and awaits settlement. */
  async function endedBattle(mode: 'snapshot' | 'journal') {
    const access = freshAccess(SOLO);
    enrollSoloWorkspace(access, twoUnitCompany(), mode);
    const desk = soloOperationDesk(access);
    const review = prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'deploy',
      expected: desk.head,
      forceId: desk.forces[0].id,
      offerId: desk.offers[0].id,
    });
    const { session } = await launchSoloOperation(access, review);
    commitSoloAction(access, session.id, session.events.length, {
      kind: 'Concede',
      side: GameSide.Player,
    });
    const roster = desk.pilots.map((entry) => entry.pilotId);
    const deployed = session.units.find(
      (unit) => unit.side === GameSide.Player,
    )!.pilotRef!;
    return { access, matchId: session.id, roster, deployed };
  }

  it.each(['snapshot', 'journal'] as const)(
    'refuses every write to a deployed %s roster pilot, so the battle still settles',
    async (mode) => {
      const { access, matchId, deployed } = await endedBattle(mode);
      pilots().addXp(deployed, 5000);
      const before = pilots().getById(deployed);
      const results = await attempt(deployed, matchId);
      const untouched = pilots().getById(deployed);
      let settled: unknown;
      try {
        settled = applySoloBattle(access, matchId).result;
      } catch (error) {
        settled = (error as Error).message;
      }
      expect({ results, untouched, settled }).toEqual({
        results: writes(matchId).map(() => refused),
        untouched: before,
        settled: 'defeat',
      });
      const credited = pilots().getById(deployed)!;
      expect(credited.battleRecords).toEqual([
        expect.objectContaining({ matchId, campaignId: SOLO }),
      ]);

      const read = await call(pilotHandler, 'GET', { id: deployed });
      expect(read.status).toBe(200);
    },
  );

  it.each(['snapshot', 'journal'] as const)(
    'refuses every write to undeployed and reserve %s roster pilots',
    async (mode) => {
      const { matchId, roster, deployed } = await endedBattle(mode);
      const idle = roster.filter((id) => id !== deployed);
      expect(idle).toHaveLength(2);
      for (const pilotId of idle) {
        pilots().addXp(pilotId, 5000);
        const before = pilots().getById(pilotId);
        for (const result of await attempt(pilotId, matchId))
          expect(result).toEqual(refused);
        expect(pilots().getById(pilotId)).toEqual(before);
        expect((await call(pilotHandler, 'GET', { id: pilotId })).status).toBe(
          200,
        );
      }
    },
  );

  it('refuses a destructive write if the enrolled roster cannot be read', async () => {
    enroll();
    const id = createSoloPilot('Unknown', 4);
    const db = getSQLiteService().getDatabase();
    db.prepare("UPDATE campaigns SET payload='not-json' WHERE id=?").run(SOLO);
    expect(await call(pilotHandler, 'DELETE', { id })).toEqual(refused);
    expect(pilots().exists(id)).toBe(true);
  });

  it('keeps writes for regular and headless Phase 3 pilots beside an enrolled workspace', async () => {
    enroll();
    const headlessPilot = setupSolo('snapshot', 'headless-pilots').pilotId;
    // A record nobody can read must not lock unrelated vault pilots.
    expect(saveCampaign(legacyEnvelope('legacy-broken'), 0).kind).toBe('ok');
    getSQLiteService()
      .getDatabase()
      .prepare("UPDATE campaigns SET payload='not-json' WHERE id=?")
      .run('legacy-broken');
    for (const pilotId of [createSoloPilot('Vault', 4), headlessPilot]) {
      pilots().addXp(pilotId, 5000);
      const renamed = await call(
        pilotHandler,
        'PUT',
        { id: pilotId },
        { name: 'Renamed' },
      );
      expect(renamed.status).toBe(200);
      expect(pilots().getById(pilotId)!.name).toBe('Renamed');
      for (const route of [gunneryHandler, pilotingHandler])
        expect(
          (await call(route as Route, 'POST', { id: pilotId })).status,
        ).toBe(200);
      const ability = await call(abilityHandler, 'POST', { id: pilotId }, {});
      expect(ability.json.error).toBe('Missing spaId in request body');
    }
    const deleted = await call(pilotHandler, 'DELETE', {
      id: headlessPilot,
    });
    expect(deleted.status).toBe(200);
    expect(pilots().exists(headlessPilot)).toBe(false);
  });

  it('reads no campaign roster for a pilot write when no workspace is enrolled', async () => {
    const pilotId = createSoloPilot('Vault', 4);
    const db = getSQLiteService().getDatabase();
    const prepare = jest.spyOn(db, 'prepare');
    try {
      const renamed = await call(
        pilotHandler,
        'PUT',
        { id: pilotId },
        { name: 'Renamed' },
      );
      expect(renamed.status).toBe(200);
      expect(
        prepare.mock.calls.filter(([sql]) => sql.includes('rosterProjection')),
      ).toEqual([]);
    } finally {
      prepare.mockRestore();
    }
  });
});
