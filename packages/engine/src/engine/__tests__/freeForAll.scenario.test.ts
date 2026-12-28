/** Battles with more than two sides, where every side fights every other. */
import type {
  IGameSession,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  getPhaseActivationOrder,
  sideActingOrder,
} from '@/utils/gameplay/gameSessionActivation';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { GameEngine } from '../GameEngine';
import { InteractiveSession } from '../InteractiveSession';
import { finishSpectatorBattle } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const SIDES = [
  GameSide.Player,
  GameSide.Opponent,
  GameSide.Third,
  GameSide.Fourth,
];

function freeForAll(sideCount: number, turnLimit = 30) {
  const units = SIDES.slice(0, sideCount).map((side) =>
    adapted(LOCUST, side, `${side}-1-locust`),
  );
  const engine = new GameEngine({
    mapRadius: 10,
    seed: 11,
    sequencedTurns: true,
    turnLimit,
  });
  return engine.createInteractiveSession(
    units.slice(0, 1),
    units.slice(1),
    units.map(({ id }, index) => pilot(id, SIDES[index]!)),
  );
}

const lastPayload = <T>(session: IGameSession, type: GameEventType): T =>
  session.events.findLast((event) => event.type === type)!.payload as T;

it('starts every side at the same distance from its neighbours, facing in', () => {
  const units = Object.values(
    freeForAll(3).getSession().currentState.units,
  ).map(({ position, facing }) => ({ position, facing }));
  const gaps = [
    [0, 1],
    [1, 2],
    [0, 2],
  ].map(([a, b]) => hexDistance(units[a!]!.position, units[b!]!.position));
  expect(gaps).toEqual([10, 10, 10]);
  expect(new Set(units.map(({ facing }) => facing)).size).toBe(3);
});

it('gives every side its weapons, movement and tonnage back on recovery', async () => {
  const live = freeForAll(4);
  live.advancePhase();
  const units = SIDES.map((side) => adapted(LOCUST, side, `${side}-1-locust`));
  const recovered = await InteractiveSession.fromLocalSessionWithUnits(
    live.getSession(),
    units,
  );
  const built = (session: InteractiveSession) =>
    units.map(({ id }) => ({
      weapons: session.getBuiltWeapons(id).length,
      walkMP: session.getMovementCapability(id)?.walkMP,
      tons: session.getUnitTonnage(id),
    }));
  expect(built(recovered)).toEqual(built(live));
});

it('lets one unit of each side act in turn, the lowest roll first', () => {
  const session = freeForAll(4);
  session.advancePhase();
  const rolled = session.getSession();
  const { sideRolls, winner } = lastPayload<IInitiativeRolledPayload>(
    rolled,
    GameEventType.InitiativeRolled,
  );
  const { order } = lastPayload<IInitiativeOrderSetPayload>(
    rolled,
    GameEventType.InitiativeOrderSet,
  );
  const total = (side: GameSide) => {
    const roll = sideRolls!.find((each) => each.side === side)!;
    return roll.rolls[0]! + roll.modifier!;
  };
  expect(order!.map(total)).toEqual(order!.map(total).sort((a, b) => a - b));
  expect(winner).toBe(order!.at(-1));
  // Nobody chooses the order, so the roll itself starts movement.
  expect(pendingInitiativeWinner(rolled)).toBeNull();
  expect(rolled.currentState.phase).toBe(GamePhase.Movement);
  expect(getPhaseActivationOrder(rolled)).toEqual(
    order!.map((side) => `${side}-1-locust`),
  );
});

it('plays a whole battle of three sides until one is left', () => {
  const done = finishSpectatorBattle(freeForAll(3, 200));
  const { result, status, units } = done.currentState;
  expect(status).toBe(GameStatus.Completed);
  const standing = Object.values(units).filter(
    (unit) => !unit.destroyed && !unit.hasRetreated && !unit.hasEjected,
  );
  expect(standing.map(({ side }) => side)).toEqual([result!.winner]);
  // Every side took part, and a replay reaches the same end.
  expect(battleSides(units)).toHaveLength(3);
  expect(
    hydrateGameSessionFromEvents(done.id, done.events).currentState,
  ).toEqual(done.currentState);
});

it('lets the others fight on when one side concedes', () => {
  const session = freeForAll(3);
  session.advancePhase();
  session.concede(GameSide.Player);
  const { status, units } = session.getSession().currentState;
  expect(status).toBe(GameStatus.Active);
  expect(units['player-1-locust']).toMatchObject({ hasRetreated: true });
  expect(getPhaseActivationOrder(session.getSession())).toHaveLength(2);

  session.concede(GameSide.Third);
  expect(session.getSession().currentState).toMatchObject({
    status: GameStatus.Completed,
    result: { winner: GameSide.Opponent, reason: 'concede' },
  });
});

it('rolls next turn only for the sides still in the fight', () => {
  const session = freeForAll(3);
  session.concede(GameSide.Opponent);
  session.advancePhase();
  expect(sideActingOrder(session.getSession().currentState)).toHaveLength(2);
});

it('is a draw at the turn limit while more than one side stands', () => {
  const session = freeForAll(4, 1);
  const done = finishSpectatorBattle(session);
  expect(done.currentState.result).toMatchObject({
    winner: 'draw',
    reason: 'turn_limit',
  });
});
