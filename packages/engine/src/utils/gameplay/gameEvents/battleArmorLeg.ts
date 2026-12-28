import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type ILegAttackResolvedPayload,
} from '@/types/gameplay';

import { createBattleArmorEventBase } from './battleArmorCommon';

/** A squad's leg attack, on a Mek or a vehicle. */
export function createLegAttackResolvedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  targetUnitId: string,
  hit: boolean,
  damage: number,
  hitLocation: string,
  critModifier: number,
  survivingTroopers: number,
): IGameEvent {
  const payload: ILegAttackResolvedPayload = {
    unitId,
    targetUnitId,
    hit,
    damage,
    hitLocation,
    critModifier,
    survivingTroopers,
  };
  return {
    ...createBattleArmorEventBase(
      { gameId, sequence, turn, phase, unitId },
      GameEventType.LegAttackResolved,
    ),
    payload,
  };
}
