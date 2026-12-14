/** @spec openspec/specs/encounter-system/spec.md */
import { readSoloRules } from '@/lib/campaign/authority/soloCampaign';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { EncounterStatus } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSession';

import { setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();
afterEach(() => {
  jest.restoreAllMocks();
});

function ordinaryEncounter() {
  const { access, selection, playerForceId, unitId, unitRef } =
    setupSolo('snapshot');
  const service = getEncounterService();
  const forces = getForceRepository();
  const slot = forces.getForceById(playerForceId)!.assignments[0];
  expect(forces.updateAssignment(slot.id, { unitId: unitRef }).success).toBe(
    true,
  );
  const clone = service.cloneEncounter(selection.encounterId, 'Standalone');
  if (!clone.id) throw new Error(clone.error);
  const id = clone.id;
  const session = startGame(
    createGameSession(
      {
        mapRadius: 9,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
        encounterId: id,
      },
      [],
    ),
    GameSide.Player,
  );
  const reassign = () =>
    forces.updateAssignment(slot.id, {
      unitId: unitRef,
      campaignId: access.campaignId,
      rosterUnitId: unitId,
    });
  return { service, id, session, reassign };
}

it('keeps an ordinary launched match completable when the force changes campaigns later', () => {
  const { service, id, session, reassign } = ordinaryEncounter();
  expect(service.linkGameSession(id, session.id, session.events).success).toBe(
    true,
  );
  expect(reassign().success).toBe(true);
  const terminal = endGame(session, GameSide.Opponent, 'concede').events;
  expect(service.completeEncounter(id, session.id, terminal)).toMatchObject({
    success: true,
  });
  expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Completed);
});

it('refuses forged openings and rechecks the assigned campaign on ordinary linking', () => {
  const { service, id, session, reassign } = ordinaryEncounter();
  for (const patch of [
    { replayFidelityVersion: 4 },
    { replayFidelityVersion: 2 },
    { config: { ...session.config, seed: undefined } },
    { units: [{ campaignCondition: {} }] },
    { config: { ...session.config, houseRules: {} } },
  ]) {
    const events = JSON.parse(JSON.stringify(session.events));
    Object.assign(events[0].payload, patch);
    expect(service.linkGameSession(id, session.id, events).success).toBe(false);
  }
  expect(reassign().success).toBe(true);
  expect(service.linkGameSession(id, session.id, session.events).success).toBe(
    false,
  );
  expect(service.getEncounter(id)?.status).toBe(EncounterStatus.Ready);
});
it.each(['snapshot', 'journal'] as const)(
  'refuses a legacy launch that would lose the %s campaign selection',
  async (mode) => {
    const {
      access,
      selection: { encounterId, missionId, scenarioId },
    } = setupSolo(mode);
    expect(readSoloRules(access).rules.selection.overrides).toEqual({
      rangedPenaltyPerWound: 0,
    });
    const service = getEncounterService();
    expect(service.validateEncounter(encounterId).errors).toEqual([]);
    const lookup = jest.spyOn(getCanonicalUnitService(), 'getById');
    const result = await service.launchEncounter(encounterId, {
      campaignId: access.campaignId,
      contractId: missionId,
      scenarioId,
    });
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/solo|house rules/i),
    });
    expect(service.getEncounter(encounterId)?.status).toBe(
      EncounterStatus.Ready,
    );
    expect(await service.launchEncounter(encounterId)).toMatchObject({
      success: false,
      error: expect.stringMatching(/solo|house rules/i),
    });
    expect(lookup).not.toHaveBeenCalled();
  },
);
