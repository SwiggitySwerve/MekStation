/**
 * Co-op mission launch of custom designs pinned to a library revision.
 *
 * Two roster units of one custom design carry different pinned versions in
 * the server-persisted campaign roster. Launch must build each from its own
 * revision, never the latest save and never a version the client supplies,
 * and must refuse before any match write when a pinned revision is
 * missing or unreadable. Recovery keeps the recorded snapshots after the
 * library changes again.
 */

import assert from 'node:assert/strict';

import { pinCoopCustomRevisions } from '@/lib/multiplayer/server/coopMissionCustomRevision';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { GameSide } from '@/types/gameplay';

import { DurableMatchStore } from '../DurableMatchStore';
import { MatchHostRegistry } from '../MatchHostRegistry';
import {
  CreatedSchema,
  launchedUnits,
  leftArm,
  libraryPayload,
  openRevisionFixture as openFixture,
  post,
  unbindAssignment,
  type IRevisionFixture as IFixture,
} from './coopMissionCreate.revisionFixture';

/** What the player reads, with the unit's name in the campaign. */
const LOST =
  'Mech v2 cannot deploy: its design no longer exists or cannot be read. Deploy another unit.';

describe('co-op mission launch of pinned custom revisions', () => {
  let fixture: IFixture | undefined;

  afterEach(async () => {
    await fixture?.close();
    fixture = undefined;
    jest.restoreAllMocks();
  });

  it.each([
    ['canonical', 'custom-atlas', false],
    ['custom', 'atlas-as7-d', false],
    ['custom', 'custom-atlas', true],
  ] as const)(
    'rejects a contradictory or ambiguous %s assignment for %s (duplicate %s)',
    (unitSource, unitRef, duplicate) => {
      const slot = { unitId: 'unit-v1', unitRef, side: 'player' as const };
      const unit = {
        ...slot,
        unitSource,
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
        readiness: 'Ready' as const,
      };
      const result = pinCoopCustomRevisions(
        [slot],
        duplicate ? [unit, { ...unit, sourceVersion: 2 }] : [unit],
      );
      expect(result).toMatchObject({ kind: 'refused', reason: 'unit-ref' });
    },
  );

  it('launches two units of one design from their own pinned versions and keeps them after the library changes', async () => {
    fixture = await openFixture((designId) => ({
      host: [
        { unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 },
        { unitId: 'unit-v2', unitRef: designId, sourceVersion: 2 },
      ],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    const response = await post(fixture.request, fixture.host);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { matchId } = CreatedSchema.parse(response.body);

    const launched = await launchedUnits(fixture.store, matchId);
    expect(launched.get('unit-v1')?.unitRef).toBe(fixture.designId);
    expect(launched.get('unit-v2')?.unitRef).toBe(fixture.designId);
    expect(leftArm(launched.get('unit-v1'))).toBe(30);
    expect(leftArm(launched.get('unit-v2'))).toBe(10);
    expect(launched.get('unit-guest')?.customUnitDefinition).toBeUndefined();

    // The source changes after launch; recovery keeps the recorded revisions.
    assert.ok(
      getUnitRepository().update(fixture.designId, {
        data: libraryPayload(5),
      }).success,
    );
    const reopened = new DurableMatchStore({ path: fixture.matchPath });
    const registry = new MatchHostRegistry({ store: reopened });
    try {
      const recovery = await registry.recoverActiveMatches();
      expect(recovery.failed).toBe(0);
      const recovered = registry.get(matchId);
      assert.ok(recovered);
      const units = new Map(
        recovered.getSessionForTests().units.map((unit) => [unit.id, unit]),
      );
      expect(leftArm(units.get('unit-v1'))).toBe(30);
      expect(leftArm(units.get('unit-v2'))).toBe(10);
    } finally {
      await registry.closeMatch(matchId);
      reopened.close();
    }
  });

  it('ignores a version in the client registration state and keeps the persisted pin', async () => {
    fixture = await openFixture(
      (designId) => ({
        host: [{ unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 }],
        guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
      }),
      (state) => ({
        ...state,
        rosterUnits: Object.fromEntries(
          Object.entries(state.rosterUnits).map(([id, unit]) => [
            id,
            id === 'unit-v1' ? { ...unit, sourceVersion: 3 } : unit,
          ]),
        ),
      }),
    );
    const response = await post(fixture.request, fixture.host);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { matchId } = CreatedSchema.parse(response.body);
    const launched = await launchedUnits(fixture.store, matchId);
    expect(leftArm(launched.get('unit-v1'))).toBe(30);
  });

  // Simulate a co-op session registered before the assignment check.
  // The live session cannot vouch for a revision missing on the server.
  function removeHistoricalPin(campaignId: string, unitId: string) {
    unbindAssignment(campaignId, unitId);
    const db = getSQLiteService().getDatabase();
    const { payload } = db
      .prepare('SELECT payload FROM campaigns WHERE id = ?')
      .get(campaignId) as { payload: string };
    const record = JSON.parse(payload);
    const row = record.body.rosterProjection.units.find(
      (unit: { unitId: string }) => unit.unitId === unitId,
    );
    delete row.sourceVersion;
    db.prepare('UPDATE campaigns SET payload = ? WHERE id = ?').run(
      JSON.stringify(record),
      campaignId,
    );
  }

  it('cannot prove a legacy custom revision from the latest library save', async () => {
    fixture = await openFixture((designId) => ({
      host: [{ unitId: 'unit-latest', unitRef: designId, sourceVersion: 2 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    removeHistoricalPin(fixture.campaignId, 'unit-latest');
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_DESIGN_UNAVAILABLE',
      error: LOST.replace('v2', 'latest'),
    });
    expect(fixture.census()).toEqual(before);
  });

  // A legacy roster saved before assignments has only the library revision.
  it('refuses before any match write when an unbound pinned version becomes unavailable', async () => {
    fixture = await openFixture((designId) => ({
      host: [
        { unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 },
        { unitId: 'unit-v2', unitRef: designId, sourceVersion: 2 },
      ],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    unbindAssignment(fixture.campaignId, 'unit-v2');
    // Pruned after registration; the latest (v3) must not stand in for it.
    getSQLiteService()
      .getDatabase()
      .prepare('DELETE FROM unit_versions WHERE unit_id = ? AND version = 2')
      .run(fixture.designId);
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_DESIGN_UNAVAILABLE',
      error: LOST,
    });
    expect(fixture.census()).toEqual(before);
  });

  it('refuses before any match write when an unbound pinned revision is unreadable', async () => {
    fixture = await openFixture((designId) => ({
      host: [{ unitId: 'unit-v2', unitRef: designId, sourceVersion: 2 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    unbindAssignment(fixture.campaignId, 'unit-v2');
    getSQLiteService()
      .getDatabase()
      .prepare(
        'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 2',
      )
      .run('{"armor":', fixture.designId);
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_DESIGN_UNAVAILABLE',
      error: LOST,
    });
    expect(fixture.census()).toEqual(before);
  });

  it.each([
    ['pinned', 1],
    ['unversioned', undefined],
  ] as const)(
    'refuses a %s stored custom unit the client relabels as canonical',
    async (_label, sourceVersion) => {
      fixture = await openFixture(
        (designId) => ({
          host: [
            {
              unitId: 'unit-custom',
              unitRef: designId,
              sourceVersion: sourceVersion ?? 2,
            },
          ],
          guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
        }),
        (state) => ({
          ...state,
          rosterUnits: Object.fromEntries(
            Object.entries(state.rosterUnits).map(([id, unit]) => [
              id,
              id === 'unit-custom'
                ? {
                    ...unit,
                    unitRef: 'atlas-as7-d',
                    unitSource: 'canonical' as const,
                  }
                : unit,
            ]),
          ),
        }),
      );
      if (sourceVersion === undefined)
        removeHistoricalPin(fixture.campaignId, 'unit-custom');
      expect(
        fixture.request.unitBootstrap.find(
          (unit) => unit.unitId === 'unit-custom',
        )?.unitRef,
      ).toBe(fixture.designId);
      // The host now restores the durable roster instead of the registration
      // claim. Send the forged reference explicitly at the launch boundary.
      const forged = {
        ...fixture.request,
        unitBootstrap: fixture.request.unitBootstrap.map((unit) =>
          unit.unitId === 'unit-custom'
            ? { ...unit, unitRef: 'atlas-as7-d' }
            : unit,
        ),
      };
      const before = fixture.census();
      const response = await post(forged, fixture.host);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'COOP_MISSION_INVALID_UNIT_REF',
      });
      expect(fixture.census()).toEqual(before);
    },
  );

  it('sizes the enemy to saved designs the campaign holds no copy of', async () => {
    fixture = await openFixture((designId) => ({
      host: [
        { unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 },
        { unitId: 'unit-v2', unitRef: designId, sourceVersion: 2 },
      ],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    const { campaignId, designId } = fixture;
    unbindAssignment(campaignId, 'unit-v1');
    unbindAssignment(campaignId, 'unit-v2');
    const response = await post(fixture.request, fixture.host);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { matchId } = CreatedSchema.parse(response.body);

    const enemies = [
      ...(await launchedUnits(fixture.store, matchId)).values(),
    ].filter(({ side }) => side === GameSide.Opponent);
    const sent = fieldedBattleValue(campaignId, [
      { unitRef: designId, libraryVersion: 1 },
      { unitRef: designId, libraryVersion: 2 },
      { unitRef: 'marauder-mad-3r' },
    ]);
    const met = fieldedBattleValue(
      campaignId,
      enemies.map(({ unitRef }) => ({ unitRef })),
    );
    // The two Atlases alone, about 1,900 each, outweigh what the guest sends.
    expect(met).toBeGreaterThan(3600);
    expect(Math.abs(met - sent)).toBeLessThan(sent * 0.15);
  });

  it('refuses a design without a Battle Value and names the unit', async () => {
    fixture = await openFixture((designId) => ({
      host: [{ unitId: 'unit-v2', unitRef: designId, sourceVersion: 2 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    unbindAssignment(fixture.campaignId, 'unit-v2');
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE custom_units SET tonnage = -1 WHERE id = ?')
      .run(fixture.designId);
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response).toMatchObject({
      status: 409,
      body: {
        code: 'COOP_MISSION_DESIGN_UNAVAILABLE',
        error:
          'Mech v2 cannot deploy: its Battle Value cannot be worked out. Deploy another unit.',
      },
    });
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a version supplied in the client bootstrap', async () => {
    fixture = await openFixture((designId) => ({
      host: [{ unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    const before = fixture.census();
    const response = await post(
      {
        ...fixture.request,
        unitBootstrap: fixture.request.unitBootstrap.map((unit) => ({
          ...unit,
          sourceVersion: 3,
        })),
      },
      fixture.host,
    );
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });
});
