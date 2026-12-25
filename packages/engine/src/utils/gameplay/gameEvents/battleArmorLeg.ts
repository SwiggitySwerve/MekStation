import type { ILegAttackResolvedPayload } from '@/types/gameplay';

import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
} from '@/types/gameplay';

import { createBattleArmorEventBase as createBattleArmorLegEventBase } from './battleArmorCommon';

/**
 * Emitted for every PR-L3 BA leg-attack resolution (Mek or Vehicle target),
 * carrying the resolved hit / damage / hitLocation / critModifier shape.
 */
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
    ...createBattleArmorLegEventBase(
      { gameId, sequence, turn, phase, unitId },
      GameEventType.LegAttackResolved,
    ),
    payload,
  };
}
