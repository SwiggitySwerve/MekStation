import type { ILegAttackResolvedPayload } from '@/types/gameplay';

import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
} from '@/types/gameplay';

import {
  createBattleArmorEventBase as createBattleArmorLegEventBase,
  type IBattleArmorEventContext,
} from './battleArmorCommon';

/**
 * Emitted for every PR-L3 BA leg-attack resolution (Mek or Vehicle target),
 * carrying the resolved hit / damage / hitLocation / critModifier shape.
 */
interface ICreateLegAttackResolvedEventInput extends IBattleArmorEventContext {
  readonly targetUnitId: string;
  readonly hit: boolean;
  readonly damage: number;
  readonly hitLocation: string;
  readonly critModifier: number;
  readonly survivingTroopers: number;
}

type LegAttackResolvedLegacyArgs = [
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
];

function legAttackResolvedInput(
  input: ICreateLegAttackResolvedEventInput | string,
  legacy: [] | LegAttackResolvedLegacyArgs,
): ICreateLegAttackResolvedEventInput {
  if (typeof input !== 'string') return input;
  const [
    sequence,
    turn,
    phase,
    unitId,
    targetUnitId,
    hit,
    damage,
    hitLocation,
    critModifier,
    survivingTroopers,
  ] = legacy as LegAttackResolvedLegacyArgs;
  return {
    gameId: input,
    sequence,
    turn,
    phase,
    unitId,
    targetUnitId,
    hit,
    damage,
    hitLocation,
    critModifier,
    survivingTroopers,
  };
}

export function createLegAttackResolvedEvent(
  input: ICreateLegAttackResolvedEventInput | string,
  ...legacy: [] | LegAttackResolvedLegacyArgs
): IGameEvent {
  const eventInput = legAttackResolvedInput(input, legacy);
  const payload: ILegAttackResolvedPayload = {
    unitId: eventInput.unitId,
    targetUnitId: eventInput.targetUnitId,
    hit: eventInput.hit,
    damage: eventInput.damage,
    hitLocation: eventInput.hitLocation,
    critModifier: eventInput.critModifier,
    survivingTroopers: eventInput.survivingTroopers,
  };
  return {
    ...createBattleArmorLegEventBase(
      eventInput,
      GameEventType.LegAttackResolved,
    ),
    payload,
  };
}
