/**
 * Whom the computer spares: a crippled enemy, as long as its side fights with
 * honor. A side loses that for the rest of the battle when its crippled unit
 * fires on the computer's, or when it fires on one that was on its way out
 * (MegaMek 48fcb2f64, HonorUtil.java:54-79, Princess.java:4141-4201). An enemy
 * that leaves without being crippled is not spared.
 *
 * Only weapons spare: fire (FireControl.java:3363-3368), shells
 * (ArtilleryTargetingControl.java:247-260) and the choice of a move
 * (BasicPathRanker.java:831, PathRanker.java:454-457). Kicks and punches do
 * not, though MegaMek seems to mean it: PhysicalCalculator.java:299 asks about
 * the attacker instead of the target, so the answer is always no. We play what
 * it does. Do not repair that here before MegaMek does.
 *
 * A battle whose opening names `AI_FINISHES_CRIPPLED` spares nobody.
 */
import type {
  GameSide,
  IAttackDeclaredPayload,
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { AI_FINISHES_CRIPPLED } from '@/utils/gameplay/aiFinishesCrippledId';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';

import { leavesFromTurn } from './aiHoldFire';

interface IHonorBattle {
  readonly events: readonly IGameEvent[];
  readonly currentState: IGameState;
}

/**
 * Whether `enemy` lost its honor before this turn. What was shot in a turn is
 * judged at its end, so a unit crippled in the very exchange it fired in counts
 * as crippled (Princess.java:4769-4776, :5681). A blow does not count, because
 * MegaMek notes no attacker for it (TWGameManager.java:29888), nor does the
 * shot of a unit destroyed in that turn, which is no longer looked up.
 */
function isDishonored(
  { currentState: { turn: now, units }, events }: IHonorBattle,
  side: GameSide,
  enemy: GameSide,
): boolean {
  return events.some(({ payload, turn, type }) => {
    if (type !== GameEventType.AttackDeclared || turn >= now) return false;
    const { attackerId, targetId } = payload as IAttackDeclaredPayload;
    const attacker = units[attackerId];
    const target = units[targetId];
    if (attacker?.side !== enemy || target?.side !== side) return false;
    const wasOnTheWay = () =>
      (target.isRetreating || target.isWithdrawing) === true &&
      (leavesFromTurn(events, targetId) ?? Infinity) <= turn;
    return (
      ((attacker.crippledInTurn ?? Infinity) <= turn || wasOnTheWay()) &&
      !events.some(
        (event) =>
          event.type === GameEventType.UnitDestroyed &&
          event.turn === turn &&
          (event.payload as IUnitDestroyedPayload).unitId === attackerId,
      )
    );
  });
}

/** Whether the battle opened with the rule that its computers spare nobody. */
function finishes({ events }: IHonorBattle): boolean {
  const opening = events.find(({ type }) => type === GameEventType.GameCreated);
  return Boolean(
    (
      opening?.payload as IGameCreatedPayload | undefined
    )?.config.optionalRules.includes(AI_FINISHES_CRIPPLED),
  );
}

/** The units the computer of `side` neither fires at nor weighs as it moves. */
export function sparedBy(
  battle: IHonorBattle,
  side: GameSide | undefined,
): ReadonlySet<string> {
  const crippled = Object.values(battle.currentState.units).filter(
    (unit) =>
      unit.side !== side &&
      !unit.destroyed &&
      (unit.crippledInTurn !== undefined || isUnitCrippled(unit)),
  );
  if (side === undefined || crippled.length === 0 || finishes(battle))
    return new Set();
  const dishonored = new Set(
    [...new Set(crippled.map((unit) => unit.side))].filter((enemy) =>
      isDishonored(battle, side, enemy),
    ),
  );
  return new Set(
    crippled.filter((unit) => !dishonored.has(unit.side)).map(({ id }) => id),
  );
}
