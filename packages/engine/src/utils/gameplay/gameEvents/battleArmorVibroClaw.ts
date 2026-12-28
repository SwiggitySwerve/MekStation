/**
 * VibroClawAttackResolved event factory.
 *
 * Emitted once per resolved BA
 * vibro-claw melee attack. Record event — damage application flows through
 * standard `DamageApplied` events emitted by the same dispatch (one per
 * claw-sized cluster), never through a side-channel.
 */

import type { IVibroClawAttackResolvedPayload } from '@/types/gameplay';

import { GameEventType, type IGameEvent } from '@/types/gameplay';

import {
  createBattleArmorEventBase,
  type IBattleArmorEventContext,
} from './battleArmorCommon';

export function createVibroClawAttackResolvedEvent(
  input: IBattleArmorEventContext & IVibroClawAttackResolvedPayload,
): IGameEvent {
  const payload: IVibroClawAttackResolvedPayload = {
    unitId: input.unitId,
    targetUnitId: input.targetUnitId,
    damage: input.damage,
    missileHits: input.missileHits,
    vibroClawCount: input.vibroClawCount,
    survivingTroopers: input.survivingTroopers,
  };
  return {
    ...createBattleArmorEventBase(input, GameEventType.VibroClawAttackResolved),
    payload,
  };
}
