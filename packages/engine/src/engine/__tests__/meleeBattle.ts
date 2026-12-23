/** A catalog battle brought to its first physical attack phase, units adjacent. */
import type {
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { chooseAIPhysicalAttack } from '../aiPhysicalAttack';
import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

export function closeQuarters(attacker: string, target: string) {
  const battle = catalogBattle(attacker, 1, target);
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  return battle;
}

export type MeleeBattle = ReturnType<typeof closeQuarters>;

export const declared = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    .map(({ payload }) => payload as IPhysicalAttackDeclaredPayload);

/** The player's right-leg kick, as far as its declaration. */
export function playerKick({ session }: MeleeBattle) {
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
  return declared(session.getSession().events.slice(from));
}

/** What the computer does in the attacker's place: battle, then simulator. */
export function computerAttacks({ session, attacker }: MeleeBattle) {
  const live = session.getSession();
  const { units } = live.currentState;
  const grid = createRecoveredGridFromSession(live);
  const botPlayer = new BotPlayer(new SeededRandom(1));
  const choice = chooseAIPhysicalAttack({
    session: live,
    unit: units.attacker,
    enemies: [toAIUnitState(units.target, [], 4)],
    botPlayer,
    weaponsByUnit: new Map([['attacker', attacker.weapons]]),
    gunneryByUnit: new Map(),
    pilotingByUnit: new Map(),
    grid,
  });
  const events: IGameEvent[] = [];
  runPhysicalAttackForUnit({
    currentState: live.currentState,
    unitId: 'attacker',
    botPlayer,
    events,
    gameId: live.id,
    random: new SeededRandom(1),
    d6Roller: () => 6,
    grid,
  });
  return { choice: choice?.payload, simulated: declared(events) };
}
