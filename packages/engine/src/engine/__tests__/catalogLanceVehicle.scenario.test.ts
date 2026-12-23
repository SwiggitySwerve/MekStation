/**
 * A lance against a vehicle may pierce the armor it leaves: on 10+ one point
 * reaches the structure, its critical at -2 (TWGameManager.java:14606-14625,
 * MegaMek 48fcb2f64a1b).
 */
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import {
  GameEventType,
  MovementType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { closeQuarters, type MeleeBattle } from './meleeBattle';
import { hasMoved } from './unitCircumstances';

/** 30 tons, lance in the right arm. */
const MANTIS = 'battlemechs/4-clan-invasion/standard/Mantis MTS-L';
/** 60 tons, 42 armor and 6 structure on the front. */
const MANTICORE = 'vehicles/Manticore Heavy Tank';

function duel(): MeleeBattle {
  const battle = closeQuarters(MANTIS, MANTICORE);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  return battle;
}

const of = <T>(events: readonly IGameEvent[], wanted: GameEventType) =>
  events
    .filter(({ type }) => type === wanted)
    .map(({ payload }) => payload as T);

/** The battle's lance blow on `dice`, each the face the next die shows. */
function strike(dice: readonly number[]): readonly IGameEvent[] {
  const { session, load } = duel();
  const from = session.getSession().events.length;
  // The other side may hold the first activation; it passes.
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'lance');
  // The battle takes the first face of each pair of dice.
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  return session.getSession().events.slice(from);
}

/** Attack 6 + 6, then location 3 + 4 = 7, the front without a motive roll. */
const HIT_FRONT = [6, 6, 3, 4];

describe('a lance against a vehicle', () => {
  it('adds a point of internal damage on a penetration roll of 10', () => {
    const events = strike([...HIT_FRONT, 6, 4]);
    expect(
      of<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    ).toMatchObject([
      { damage: 6, armorRemaining: 36, structureRemaining: 6 },
      { damage: 1, armorRemaining: 36, structureRemaining: 5 },
    ]);
  });

  it('pierces nothing on a 9', () => {
    const events = strike([...HIT_FRONT, 5, 4]);
    expect(
      of<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    ).toHaveLength(1);
  });

  it('takes 2 from the critical roll of the pierce', () => {
    const critical = (dice: readonly number[]) =>
      of<ICriticalHitResolvedPayload>(
        strike([...HIT_FRONT, 6, 4, ...dice]),
        GameEventType.CriticalHitResolved,
      ).length;
    // A vehicle's criticals start at 6: 4 + 3 = 7 falls to 5, 6 + 6 does not.
    expect([critical([4, 3]), critical([6, 6])]).toEqual([0, 1]);
  });

  it('pierces in the simulator too', () => {
    const { session } = duel();
    const live = session.getSession();
    const events: IGameEvent[] = [];
    const dice = [...HIT_FRONT, 6, 4];
    let next = 0;
    runPhysicalAttackForUnit({
      currentState: live.currentState,
      unitId: 'attacker',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: live.id,
      random: new SeededRandom(1),
      d6Roller: () => dice[next++] ?? 3,
      grid: createRecoveredGridFromSession(live),
    });
    expect(
      of<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    ).toMatchObject([
      { damage: 6, structureRemaining: 6 },
      { damage: 1, structureRemaining: 5 },
    ]);
  });
});
