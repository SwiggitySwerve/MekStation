import type { EncounterMission } from '@/types/scenario/BattleMission';

import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { GameStatus } from '@/types/gameplay';

import { campaignOutcome } from '../campaignBattle';
import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { restart, withSoloDatabase } from './soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

withSoloDatabase();

it.each<[EncounterMission, number]>([
  [{ kind: 'base', attacker: 'player' }, 1],
  [{ kind: 'breakthrough', attacker: 'opponent' }, 0],
  [{ kind: 'control_points', attacker: 'player' }, 4],
])('fights a solo battle over %o and settles it', async (mission, points) => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    mission,
    turnLimit: 8,
    commandId: 'prepare',
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  });
  const { session } = await launchSoloOperation(access, review);
  expect(session.currentState.mission).toMatchObject(mission);
  expect(Object.keys(session.currentState.objectives ?? {})).toHaveLength(
    points,
  );
  const ended = simulateSoloBattle(access, session.id, session.events.length);
  expect(ended.session.currentState.status).toBe(GameStatus.Completed);
  restart();
  expect(loadSoloBattle(access, session.id)).toEqual(ended);
  const receipt = applySoloBattle(access, session.id);
  expect(receipt.unitIds).toEqual(['alpha']);
});
