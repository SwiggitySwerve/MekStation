/**
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { EncounterStatus } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';

import { campaignOutcome } from '../campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import {
  createSoloPilot,
  restart,
  setupSolo,
  withSoloDatabase,
} from './soloFixture';

withSoloDatabase();

type Setup = ReturnType<typeof setupSolo>;

function rosterSource({ access }: Setup) {
  const source = readCampaign(access.campaignId);
  if (source.kind !== 'ok' || !source.record.body.rosterProjection)
    throw new Error('Missing roster');
  return { record: source.record, roster: source.record.body.rosterProjection };
}

it.each(['snapshot', 'journal'] as const)(
  'refuses an opponent assigned a reserve pilot belonging to the %s campaign',
  (mode) => {
    const setup = setupSolo(mode);
    const { record, roster } = rosterSource(setup);
    const reserve = {
      ...roster.pilots[0],
      pilotId: setup.opponentId,
      pilotName: 'Derek',
      assignedUnitId: undefined,
      unitRef: undefined,
    };
    const rosterProjection = { ...roster, pilots: [...roster.pilots, reserve] };
    expect(
      saveCampaign(
        {
          ...record,
          body: { ...record.body, rosterProjection },
        },
        record.version,
      ).kind,
    ).toBe('ok');
    restart();
    expect(() => previewSoloEncounter(setup.access, setup.selection)).toThrow(
      /opponent.*campaign pilot/i,
    );
    expect(
      getEncounterService().getEncounter(setup.selection.encounterId)?.status,
    ).toBe(EncounterStatus.Ready);
  },
);

/** Enroll another copy of the same construction, keeping the old unit on
 * the roster even when it is no longer selected for this deployment. */
function addWingmate(setup: Setup, slot: 0 | 1) {
  const { record, roster } = rosterSource(setup);
  const unitId = 'company-roster-10';
  const pilotId = createSoloPilot('Ari', 3);
  const wingmate = {
    ...roster.units[0],
    unitId,
    pilotId,
    readiness: 'Ready' as const,
  };
  const pilot = {
    ...roster.pilots[0],
    pilotId,
    pilotName: 'Ari',
    assignedUnitId: unitId,
    wounds: 0,
  };
  const rosterProjection = {
    ...roster,
    pilots: [...roster.pilots, pilot],
    units: [...roster.units, wingmate],
  };
  const unitIds = slot === 1 ? [setup.unitId, unitId] : [unitId];
  const forces = record.body.forces.map(
    ([id, force]) => [id, { ...force, unitIds }] as const,
  );
  expect(
    saveCampaign(
      {
        ...record,
        body: { ...record.body, rosterProjection, forces },
      },
      record.version,
    ).kind,
  ).toBe('ok');
  const repository = getForceRepository();
  const assigned = repository.getForceById(setup.playerForceId)!.assignments[
    slot
  ];
  expect(
    repository.updateAssignment(assigned.id, {
      unitId: setup.unitRef,
      campaignId: record.campaignId,
      rosterUnitId: unitId,
      pilotId,
    }).success,
  ).toBe(true);
  return { unitId, pilotId };
}

it('deploys exactly the selected members of a larger force and rejects substitutions', async () => {
  const setup = setupSolo('snapshot');
  const wingmate = addWingmate(setup, 1);
  const { access, selection, playerForceId, unitId } = setup;
  const forces = getForceRepository();
  const slot = forces.getForceById(playerForceId)!.assignments[1];
  expect(forces.clearAssignment(slot.id).success).toBe(true);
  expect(() => previewSoloEncounter(access, selection)).toThrow(/membership/);
  for (const rosterUnitIds of [
    [wingmate.unitId],
    ['foreign'],
    [unitId, unitId],
    [],
  ]) {
    expect(() =>
      previewSoloEncounter(access, { ...selection, rosterUnitIds }),
    ).toThrow();
  }
  const preview = previewSoloEncounter(access, {
    ...selection,
    rosterUnitIds: [unitId],
  });
  expect(preview.request.selection.rosterUnitIds).toEqual([unitId]);
  const launch = { ...preview.request, launchId: 'selected' };
  await expect(
    launchSoloEncounter(access, {
      ...launch,
      selection: { ...selection, rosterUnitIds: [wingmate.unitId] },
    }),
  ).rejects.toThrow();
  const battle = await launchSoloEncounter(access, launch);
  expect(Object.values(battle.deployment.unitManifest)).toEqual([
    { rosterUnitId: unitId },
  ]);
  expect(rosterSource(setup).record.body.forces[0][1].unitIds).toEqual([
    unitId,
    wingmate.unitId,
  ]);
});

it('blocks a second deployment of an opponent pilot even when all player pilots and units differ', async () => {
  const setup = setupSolo('snapshot');
  const { access, selection, newEncounter, opponentForceId } = setup;
  const first = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'alpha',
  });
  addWingmate(setup, 0);
  const second = newEncounter('scenario-B');
  restart();
  expect(() => previewSoloEncounter(access, second)).toThrow(
    /already deployed/i,
  );
  const forces = getForceRepository();
  const slot = forces.getForceById(opponentForceId)!.assignments[0];
  expect(
    forces.updateAssignment(slot.id, { pilotId: createSoloPilot('Quinn', 4) })
      .success,
  ).toBe(true);
  const accepted = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, second).request,
    launchId: 'bravo',
  });
  expect(accepted.session.id).not.toBe(first.session.id);
  expect(loadSoloBattle(access, first.session.id)).toEqual(first);
});

it('keeps identical designs with different pilots and damage distinct through outcome and restart', async () => {
  const setup = setupSolo('snapshot');
  const wingmate = addWingmate(setup, 1);
  const { access, selection } = setup;
  const { session } = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'pair',
  });
  const players = session.units.filter((unit) => unit.side === GameSide.Player);
  expect(players).toHaveLength(2);
  expect(players[0].id).not.toBe(players[1].id);
  commitSoloAction(access, session.id, session.events.length, {
    kind: 'Concede',
    side: 'player',
  });
  restart();
  const { roster } = campaignOutcome(loadSoloBattle(access, session.id));
  expect(roster).toHaveLength(2);
  for (const [index, member] of [setup, wingmate].entries()) {
    const unit = players.find((entry) => entry.pilotRef === member.pilotId)!;
    expect(
      roster.find((entry) => entry.rosterUnitId === member.unitId),
    ).toMatchObject({
      unitRef: setup.unitRef,
      pilotRef: member.pilotId,
      unitId: unit.id,
      armorRemaining: { head: index === 0 ? 5 : unit.armorByLocation!.head },
      pilotState: { wounds: index === 0 ? 2 : 0 },
    });
  }
});
