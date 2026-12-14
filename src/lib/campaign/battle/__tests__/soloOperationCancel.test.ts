/**
 * Cancelling a review releases only the staging it still owns. Assets that a
 * shared-vault consumer adopted or edited survive; the campaign is released.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import { DEFAULT_PILOT_SKILLS } from '@/constants/PilotConstants';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { readSoloScenario } from '@/services/campaignPersistence/SoloBattleStore';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { ForcePosition, ForceType } from '@/types/force';
import { PilotType } from '@/types/pilot';

import {
  prepareSoloOperation,
  soloOperationDesk,
  cancelSoloOperation,
} from '../soloOperations';
import { withSoloDatabase } from './soloFixture';
import {
  twoUnitCompany,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();
afterEach(() => jest.useRealTimers());

/** Out-of-band edits arrive in a later request, so only the clock moves. */
const later = () => clockAt(Date.now() + 60_000);
/** Staging and an edit can share one millisecond, so timestamps prove nothing. */
const sameInstant = () => clockAt(Date.now());
function clockAt(now: number) {
  jest.useFakeTimers({
    now,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

function id(result: { success: boolean; id?: string; error?: string }): string {
  if (!result.success || !result.id)
    throw new Error(result.error ?? 'write failed');
  return result.id;
}
function staged(rosterUnitIds = operationSettings.rosterUnitIds) {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const first = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    rosterUnitIds,
    commandId: 'stage',
    expected: first.head,
    offerId: first.offers[0].id,
    forceId: first.forces[0].id,
  });
  const stage = readSoloOperation(soloDatabase(), access.campaignId)!;
  return {
    access,
    review,
    stage,
    cancel: () => cancelSoloOperation(access, review.launchId),
  };
}
/** An unrelated vault force, optionally carrying one existing pilot. */
function vaultForce(name: string, pilotId?: string): string {
  const forces = getForceRepository();
  const forceId = id(forces.createForce({ name, forceType: ForceType.Lance }));
  const slot = forces.getForceById(forceId)!.assignments[0];
  id(
    forces.updateAssignment(slot.id, {
      unitId: 'locust-lct-1v',
      pilotId:
        pilotId ??
        id(
          getPilotRepository().create({
            identity: { name: name + ' pilot' },
            type: PilotType.Persistent,
            skills: DEFAULT_PILOT_SKILLS,
          }),
        ),
    }),
  );
  return forceId;
}
const encounterOf = (encounterId: string) =>
  getEncounterRepository().getEncounterWithRawIds(encounterId);
function released(access: ReturnType<typeof freshAccess>) {
  const desk = soloOperationDesk(access);
  expect(desk.operation).toBeNull();
  expect(desk.missions).toEqual([]);
  expect(readSoloOperation(soloDatabase(), access.campaignId)).toBeUndefined();
}

it('releases unchanged staging without touching unrelated vault records', () => {
  const own = vaultForce('Own lance');
  const ownPilot =
    getForceRepository().getForceById(own)!.assignments[0].pilotId!;
  const encounter = id(
    getEncounterService().createEncounter({ name: 'Own skirmish' }),
  );
  id(getEncounterService().updateEncounter(encounter, { playerForceId: own }));
  const { access, stage, cancel } = staged();
  cancel();
  released(access);
  expect(encounterOf(stage.selection.encounterId)).toBeNull();
  expect(getForceRepository().getForceById(stage.playerForceId)).toBeNull();
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
  stage.opponentIds.forEach((pilot) =>
    expect(getPilotRepository().exists(pilot)).toBe(false),
  );
  expect(encounterOf(encounter)!.rawForceIds.playerForceId).toBe(own);
  expect(getForceRepository().getForceById(own)!.assignments[0].pilotId).toBe(
    ownPilot,
  );
});

it('keeps an opposing pilot that another vault force adopted', () => {
  const { access, stage, cancel } = staged();
  const pilot = stage.opponentIds[0];
  const adopter = vaultForce('Adopting lance', pilot);
  cancel();
  released(access);
  expect(getPilotRepository().exists(pilot)).toBe(true);
  expect(
    getForceRepository().getForceById(adopter)!.assignments[0].pilotId,
  ).toBe(pilot);
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
});

it('keeps a staged force that an unrelated encounter uses, with that encounter link intact', () => {
  const { access, stage, cancel } = staged();
  const other = id(
    getEncounterService().createEncounter({ name: 'Borrowed opponents' }),
  );
  id(
    getEncounterService().updateEncounter(other, {
      opponentForceId: stage.opponentForceId,
    }),
  );
  cancel();
  released(access);
  expect(encounterOf(other)!.rawForceIds.opponentForceId).toBe(
    stage.opponentForceId,
  );
  expect(
    getForceRepository().getForceById(stage.opponentForceId)!.assignments[0]
      .pilotId,
  ).toBe(stage.opponentIds[0]);
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
  expect(getForceRepository().getForceById(stage.playerForceId)).toBeNull();
  expect(encounterOf(stage.selection.encounterId)).toBeNull();
});

it('keeps forces and pilots edited outside the review', () => {
  const { access, stage, cancel } = staged();
  later();
  id(
    getForceRepository().updateForce(stage.playerForceId, {
      name: 'Renamed in the vault',
    }),
  );
  id(
    getPilotRepository().update(stage.opponentIds[0], {
      name: 'Renamed rival',
    }),
  );
  cancel();
  released(access);
  expect(getForceRepository().getForceById(stage.playerForceId)!.name).toBe(
    'Renamed in the vault',
  );
  expect(getPilotRepository().getById(stage.opponentIds[0])!.name).toBe(
    'Renamed rival',
  );
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
});

it('keeps a staged force whose slots were edited in the vault', () => {
  const { access, stage, cancel } = staged();
  const forces = getForceRepository();
  const [lead] = forces.getForceById(stage.opponentForceId)!.assignments;
  id(forces.updateAssignment(lead.id, { notes: 'Kept for a later skirmish' }));
  cancel();
  released(access);
  expect(forces.getForceById(stage.opponentForceId)!.assignments[0].notes).toBe(
    'Kept for a later skirmish',
  );
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
});

it('keeps a staged encounter repurposed with other forces', () => {
  const own = vaultForce('Replacement opponents');
  const { access, stage, cancel } = staged();
  id(
    getEncounterService().updateEncounter(stage.selection.encounterId, {
      opponentForceId: own,
    }),
  );
  cancel();
  released(access);
  const kept = encounterOf(stage.selection.encounterId)!;
  expect(kept.rawForceIds).toEqual({
    playerForceId: stage.playerForceId,
    opponentForceId: own,
  });
  expect(getForceRepository().getForceById(own)).not.toBeNull();
  expect(getForceRepository().getForceById(stage.playerForceId)).not.toBeNull();
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
  stage.opponentIds.forEach((pilot) =>
    expect(getPilotRepository().exists(pilot)).toBe(false),
  );
});

it('detaches an encounter launched elsewhere instead of trapping the campaign', () => {
  const { access, stage, cancel } = staged();
  const { encounterId } = stage.selection;
  soloDatabase()
    .prepare(
      "UPDATE encounters SET status='launched',game_session_id='elsewhere' WHERE id=?",
    )
    .run(encounterId);
  cancel();
  released(access);
  expect(encounterOf(encounterId)!.encounter.gameSessionId).toBe('elsewhere');
  expect(readSoloScenario(soloDatabase(), encounterId)).toEqual({
    campaignId: access.campaignId,
    contractId: stage.selection.missionId,
    scenarioId: stage.selection.scenarioId,
  });
  expect(
    getForceRepository().getForceById(stage.opponentForceId),
  ).not.toBeNull();
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
});

function kept(stage: ReturnType<typeof staged>['stage']) {
  const forces = getForceRepository();
  expect(forces.getForceById(stage.playerForceId)).not.toBeNull();
  expect(forces.getForceById(stage.opponentForceId)).not.toBeNull();
  stage.opponentIds.forEach((pilot) =>
    expect(getPilotRepository().exists(pilot)).toBe(true),
  );
}

it('keeps forces and pilots edited within the staging millisecond', () => {
  sameInstant();
  const { access, stage, cancel } = staged();
  id(
    getForceRepository().updateForce(stage.playerForceId, {
      name: 'Renamed in the vault',
    }),
  );
  id(
    getPilotRepository().update(stage.opponentIds[0], {
      name: 'Renamed rival',
    }),
  );
  cancel();
  released(access);
  expect(getForceRepository().getForceById(stage.playerForceId)!.name).toBe(
    'Renamed in the vault',
  );
  expect(getPilotRepository().getById(stage.opponentIds[0])!.name).toBe(
    'Renamed rival',
  );
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
});

it('keeps a staged force whose slot was repositioned', () => {
  sameInstant();
  const { access, stage, cancel } = staged();
  const forces = getForceRepository();
  const [lead] = forces.getForceById(stage.opponentForceId)!.assignments;
  const position =
    lead.position === ForcePosition.Member
      ? ForcePosition.Executive
      : ForcePosition.Member;
  id(forces.updateAssignment(lead.id, { position }));
  cancel();
  released(access);
  expect(forces.getForceById(stage.opponentForceId)!.assignments[0]).toEqual(
    expect.objectContaining({ id: lead.id, position }),
  );
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
});

it('keeps a renamed staged encounter with its forces, detached from the campaign', () => {
  sameInstant();
  const { access, stage, cancel } = staged();
  const { encounterId } = stage.selection;
  id(
    getEncounterService().updateEncounter(encounterId, {
      name: 'Kept for a vault skirmish',
    }),
  );
  cancel();
  released(access);
  expect(encounterOf(encounterId)!.encounter.name).toBe(
    'Kept for a vault skirmish',
  );
  expect(readSoloScenario(soloDatabase(), encounterId)).toBeUndefined();
  kept(stage);
});

it('keeps an opposing pilot that only another campaign roster names', () => {
  const { access, stage, cancel } = staged();
  const other = freshAccess('blue-fang');
  enrollSoloWorkspace(other, twoUnitCompany(), 'journal');
  const pilot = stage.opponentIds[0];
  const adopted = soloDatabase()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.rosterProjection.pilots[0].pilotId',?) WHERE id=?",
    )
    .run(pilot, other.campaignId);
  expect(adopted.changes).toBe(1);
  cancel();
  released(access);
  expect(getPilotRepository().exists(pilot)).toBe(true);
  expect(getForceRepository().getForceById(stage.opponentForceId)).toBeNull();
  expect(encounterOf(stage.selection.encounterId)).toBeNull();
});

it('checks all opposing seats together and preserves a roster-only claim on one pilot', () => {
  const { access, stage, cancel } = staged(['alpha', 'bravo']);
  const other = freshAccess('northern-lights');
  enrollSoloWorkspace(other, twoUnitCompany(), 'snapshot');
  expect(stage.opponentIds).toHaveLength(2);
  const db = soloDatabase();
  db.prepare(
    "UPDATE campaigns SET payload=json_set(payload,'$.body.rosterProjection.units[0].pilotId',?) WHERE id=?",
  ).run(stage.opponentIds[1], other.campaignId);
  const read = jest.spyOn(db, 'prepare');
  try {
    cancel();
    expect(
      read.mock.calls.filter(([sql]) =>
        sql.includes('campaign_pilot_instances'),
      ),
    ).toHaveLength(1);
  } finally {
    read.mockRestore();
  }
  released(access);
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(false);
  expect(getPilotRepository().exists(stage.opponentIds[1])).toBe(true);
});

it('can cancel safely even if a different campaign has unreadable roster evidence', () => {
  const { access, stage, cancel } = staged();
  const other = freshAccess('damaged');
  enrollSoloWorkspace(other, twoUnitCompany(), 'snapshot');
  soloDatabase()
    .prepare("UPDATE campaigns SET payload='not-json' WHERE id=?")
    .run(other.campaignId);
  cancel();
  released(access);
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
  expect(getForceRepository().getForceById(stage.playerForceId)).toBeNull();
});

it('retains staging that has no ownership proof', () => {
  const { access, stage, cancel } = staged();
  const db = soloDatabase();
  // A review saved before staging evidence existed has no evidence row.
  const installed = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_operation_staging'",
    )
    .get();
  if (installed) db.exec('DELETE FROM solo_operation_staging');
  cancel();
  released(access);
  expect(encounterOf(stage.selection.encounterId)).not.toBeNull();
  kept(stage);
});

it('rolls back every release when one write fails', () => {
  const { access, review, stage, cancel } = staged();
  const db = soloDatabase();
  db.exec(
    "CREATE TEMP TRIGGER fail_release BEFORE DELETE ON pilots BEGIN SELECT RAISE(ABORT,'release interrupted'); END",
  );
  expect(cancel).toThrow(/release interrupted|opposing pilot/);
  db.exec('DROP TRIGGER fail_release');
  expect(soloOperationDesk(access).operation).toMatchObject({
    kind: 'review',
    request: review,
  });
  expect(encounterOf(stage.selection.encounterId)).not.toBeNull();
  expect(getForceRepository().getForceById(stage.playerForceId)).not.toBeNull();
  expect(
    getForceRepository().getForceById(stage.opponentForceId),
  ).not.toBeNull();
  expect(getPilotRepository().exists(stage.opponentIds[0])).toBe(true);
  cancel();
  released(access);
});
