import type { EncounterMission } from '@/types/scenario/BattleMission';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { GameStatus } from '@/types/gameplay';

import { campaignOutcome } from '../campaignBattle';
import {
  commitSoloAction,
  loadSoloBattle,
  simulateSoloBattle,
} from '../soloEncounter';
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

const operation = (extra: object) => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const { head, offers, forces } = soloOperationDesk(access);
  return {
    access,
    input: {
      ...operationSettings,
      ...extra,
      commandId: 'prepare',
      expected: head,
      offerId: offers[0].id,
      forceId: forces[0].id,
    },
  };
};

it('fights a solo battle for a custom objective in the chosen conditions', async () => {
  const conditions = battleConditions({
    light: 'moonless',
    wind: 'strong',
    gravity: 1.4,
  });
  const { access, input } = operation({
    conditions,
    customObjective: 'Hold the bridge',
  });
  const { session } = await launchSoloOperation(
    access,
    prepareSoloOperation(access, input),
  );
  expect(session.config.environmentalConditions).toEqual(conditions);
  expect(session.currentState.customVictory).toEqual({
    description: 'Hold the bridge',
  });

  const ended = commitSoloAction(access, session.id, session.events.length, {
    kind: 'DeclareResult',
    winner: 'player',
  });
  expect(ended.session.currentState).toMatchObject({
    status: GameStatus.Completed,
    result: { winner: 'player', reason: 'objective' },
  });
  restart();
  expect(loadSoloBattle(access, session.id)).toEqual(ended);
  expect(applySoloBattle(access, session.id).unitIds).toEqual(['alpha']);
});

it.each([
  [
    'gravity no battle can have',
    { conditions: battleConditions({ gravity: 40 }) },
  ],
  ['an objective without words', { customObjective: '  ' }],
  [
    'two objectives',
    {
      customObjective: 'Hold the bridge',
      mission: { kind: 'base', attacker: 'player' },
    },
  ],
])('refuses %s', (_, extra) => {
  const { access, input } = operation(extra);
  expect(() => prepareSoloOperation(access, input)).toThrow();
  expect(soloOperationDesk(access).operation).toBeNull();
});
