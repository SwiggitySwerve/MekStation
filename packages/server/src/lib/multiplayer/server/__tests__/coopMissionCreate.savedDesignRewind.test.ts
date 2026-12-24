/**
 * A player saves a quad in the 'Mech editor and takes it into a co-op
 * mission. The match records the saved construction at launch. The GM then
 * rewinds the battle: it rebuilds with the same quad, although the library
 * design has been edited since.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { recoverServerInteractiveSession } from '../matchUnitBootstrap';
import {
  CreatedSchema,
  launchedUnits,
  openRevisionFixture,
  post,
  type IRevisionFixture,
} from './coopMissionCreate.revisionFixture';
import { nextRecoveryTurnStep } from './interactiveRecoveryTurn.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const UNIT = 'unit-quad';
let fixture: IRevisionFixture | undefined;

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
beforeEach(() => _setCombatJournalAuthorityModeForTests('enabled'));
afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
  _setCombatJournalAuthorityModeForTests(null);
  jest.restoreAllMocks();
});

/** The editor's copy of the catalog Scorpion, as the library stores it. */
function editorScorpion() {
  const source = getNodeCanonicalUnitService().getByIdSync('scorpion-scp-1n');
  assert.ok(source);
  const state = new UnitLoaderService().mapToUnitState(parseUnit(source), true);
  return serializeCustomUnitState(state, {
    id: 'custom-copy',
    chassis: state.chassis,
    variant: `${state.model} copy`,
    era: Era.DARK_AGE,
  });
}

it('takes a saved quad into a co-op battle and rewinds the battle with it', async () => {
  let quad = '';
  fixture = await openRevisionFixture(() => {
    const data = editorScorpion();
    const created = getUnitRepository().create({
      chassis: 'Scorpion',
      variant: 'SCP-1N copy',
      data: { ...data },
    });
    assert.ok(created.success && created.data);
    quad = created.data.id;
    return {
      host: [{ unitId: UNIT, unitRef: quad, sourceVersion: 1 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    };
  });
  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);

  const launched = (await launchedUnits(fixture.store, matchId)).get(UNIT);
  expect(launched?.unitRef).toBe(quad);
  expect(launched?.customUnitDefinition).toMatchObject({
    unitType: 'BattleMech',
    configuration: 'Quad',
  });
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  const opening = host.getSessionForTests();
  const target = (await fixture.store.getEvents(matchId)).length;
  const atTarget = opening.currentState.units[UNIT];
  // A quad's front legs fight in the arm locations.
  expect(atTarget.armor).toMatchObject({ left_arm: 10, left_leg: 10 });

  // Play on past the point the GM will return to.
  const { side, intent } = nextRecoveryTurnStep(opening);
  const meta = await fixture.store.getMatchMeta(matchId);
  const seat = meta.sideAssignments?.find((entry) => entry.side === side);
  const playerId = seat?.playerId ?? fixture.host.playerId;
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      playerId,
      ts: new Date().toISOString(),
      intent,
    },
    'conn-player',
    playerId,
  );
  expect((await fixture.store.getEvents(matchId)).length).toBeGreaterThan(
    target,
  );

  // The library design changes after launch.
  assert.ok(
    getUnitRepository().update(quad, {
      data: { ...editorScorpion(), tonnage: 20 },
    }).success,
  );

  const db = getSQLiteService().getDatabase();
  const branches = new SQLiteEventHistoryBranchStore(db);
  const stream = matchStreamRef(matchId);
  const head = readEffectiveStreamHead(db, branches, stream);
  const effective = branches.readEffectiveHead(stream);
  assert.ok(effective);
  const gm = fixture.host.playerId;
  const result = await commitGmCombatRewind(
    buildGmCombatRewindCommitDeps({
      store: fixture.store,
      meta,
      priorHeadRevision: head.revision,
      nowIso: () => new Date().toISOString(),
    }),
    {
      actorId: gm,
      role: 'gm',
      gameId: matchId,
      ownedStateRefs: [`game:${matchId}`],
    },
    {
      matchId,
      targetRevision: target,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: effective.effectiveGeneration,
      actor: gm,
      reason: 'rewind the saved quad',
    },
  );
  assert.ok(result.kind === 'committed', JSON.stringify(result));
  await host.rebuildFromActivatedBranch({
    branchId: result.activatedBranchId,
    effectiveRevision: target,
    effectiveGeneration: result.effectiveGeneration,
  });

  const rewound = host.getSessionForTests();
  expect(rewound.events).toHaveLength(target);
  expect(rewound.units.find((unit) => unit.id === UNIT)).toEqual(launched);
  expect(rewound.currentState.units[UNIT]).toEqual(atTarget);
  // The rebuilt engine still has the recorded quad's weapons and movement.
  const engine = await recoverServerInteractiveSession(
    rewound,
    undefined,
    () => 1,
    meta.coopMission,
  );
  expect(engine.getUnitWeapons(UNIT).length).toBeGreaterThan(0);
  expect(engine.getMovementCapability(UNIT)).not.toBeNull();
}, 60_000);
