/** A catalog battle brought to its first physical attack phase, units adjacent. */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
  IPSRTriggeredPayload,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { chooseAIPhysicalAttack } from '../aiPhysicalAttack';
import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { of } from './catalogSupport.test-helpers';
import { recordEvent } from './recordEvent';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

export function closeQuarters(
  attacker: string,
  target: string | CatalogUnitFile,
  setting?: ICatalogBattleSetting,
  optionalRules: readonly string[] = [],
) {
  const battle = catalogBattle(attacker, 1, target, optionalRules, setting);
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
export function computerAttacks(
  { session, attacker }: MeleeBattle,
  grid = createRecoveredGridFromSession(session.getSession()),
) {
  const live = session.getSession();
  const { units } = live.currentState;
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
    d6Roller: () => 6,
    grid,
  });
  return { choice: choice?.payload, simulated: declared(events), events };
}

/** The simulator's turn for the attacker on `dice`, then 3s. */
export function simulate(
  { session }: MeleeBattle,
  dice: readonly number[],
  manifestsByUnit?: Map<string, CriticalSlotManifest>,
) {
  const live = session.getSession();
  const events: IGameEvent[] = [];
  let next = 0;
  runPhysicalAttackForUnit({
    currentState: live.currentState,
    unitId: 'attacker',
    botPlayer: new BotPlayer(new SeededRandom(1)),
    events,
    gameId: live.id,
    d6Roller: () => dice[next++] ?? 3,
    grid: createRecoveredGridFromSession(live),
    manifestsByUnit,
  });
  return events;
}

/** Adjacent, neither having moved, the target's activation passed. */
export function duel(
  attacker: string,
  target: string | CatalogUnitFile = ATLAS,
  setting?: ICatalogBattleSetting,
  optionalRules?: readonly string[],
): MeleeBattle {
  const battle = closeQuarters(attacker, target, setting, optionalRules);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

/** Declare, then resolve on `dice` (every die after them is a 3). */
export function strike(
  { session, load }: MeleeBattle,
  attackType: PhysicalAttackType,
  dice: readonly number[] = [],
  limb?: PhysicalAttackLimb,
  context?: Parameters<MeleeBattle['session']['applyPhysicalAttack']>[4],
) {
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', attackType, limb, context);
  // The battle takes the first face of each pair of dice.
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  return {
    events,
    declared: of<IPhysicalAttackDeclaredPayload>(
      events,
      GameEventType.PhysicalAttackDeclared,
    )[0],
    resolved: of<IPhysicalAttackResolvedPayload>(
      events,
      GameEventType.PhysicalAttackResolved,
    )[0],
    damage: of<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    psrs: of<IPSRTriggeredPayload>(events, GameEventType.PSRTriggered),
  };
}

/** Destroy the first slot of the attacker's named equipment. */
export function destroySlot(
  battle: MeleeBattle,
  name: string,
  place?: string,
): void {
  const { units } = battle.session.getSession().currentState;
  const [location, slot] = Object.entries(
    units.attacker.criticalSlotManifest ?? {},
  )
    .filter(([key]) => place === undefined || key === place)
    .flatMap(([key, slots]) => slots.map((entry) => [key, entry] as const))
    .find(([, entry]) => entry.componentName === name)!;
  recordEvent(battle.session, (game, sequence) =>
    createCriticalHitResolvedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId: 'attacker',
      location,
      slotIndex: slot.slotIndex,
      componentType: slot.componentType,
      componentName: slot.componentName,
      effect: `${name} destroyed`,
      destroyed: true,
    }),
  );
}
