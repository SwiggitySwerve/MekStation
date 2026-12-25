/** What a detector that compares turns reads from the event log. */

import type { IMovementInterruptedPayload } from '@/types/gameplay';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import type { BasicBattleState } from './battleState';

import { getPayload } from '../utils/getPayload';
import { type BattleStateSnapshot, createSnapshot } from './snapshots';

type LocationValues = Record<string, number>;

export interface TurnTracking {
  /** Turn, then unit: what its damage left. */
  readonly unitArmor: Map<number, Map<string, LocationValues>>;
  readonly unitStructure: Map<number, Map<string, LocationValues>>;
  readonly unitHeat: Map<number, Map<string, number>>;
  /** The latest hex each unit declared a move to, or was stopped in. */
  readonly unitPosition: Map<string, IHexCoordinate>;
}

export function createTurnTracking(): TurnTracking {
  return {
    unitArmor: new Map(),
    unitStructure: new Map(),
    unitHeat: new Map(),
    unitPosition: new Map(),
  };
}

/** The value under `key`, made by `create` when there is none yet. */
function valueAt<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const created = create();
  map.set(key, created);
  return created;
}

/** Record where units stand, their damage and their heat. */
export function trackTurnEvent(
  event: IGameEvent,
  tracking: TurnTracking,
): void {
  switch (event.type) {
    case GameEventType.MovementInterrupted: {
      // The move stopped short of the destination its declaration named.
      const { unitId, at } = event.payload as IMovementInterruptedPayload;
      tracking.unitPosition.set(unitId, { q: at.q, r: at.r });
      break;
    }

    case GameEventType.MovementDeclared: {
      const payload = getPayload(event, GameEventType.MovementDeclared);
      if (payload?.to) {
        const { q, r } = payload.to;
        tracking.unitPosition.set(payload.unitId, { q, r });
      }
      break;
    }

    case GameEventType.DamageApplied: {
      const { unitId, location, armorRemaining, structureRemaining } =
        getPayload(event, GameEventType.DamageApplied);
      const record = (
        byTurn: Map<number, Map<string, LocationValues>>,
        remaining: number,
      ) => {
        const units = valueAt(byTurn, event.turn, () => new Map());
        valueAt(units, unitId, () => ({}))[location] = remaining;
      };
      record(tracking.unitArmor, armorRemaining);
      record(tracking.unitStructure, structureRemaining);
      break;
    }

    case GameEventType.HeatGenerated: {
      const { unitId, newTotal } = getPayload(
        event,
        GameEventType.HeatGenerated,
      );
      valueAt(tracking.unitHeat, event.turn, () => new Map()).set(
        unitId,
        newTotal,
      );
      break;
    }

    default:
      break;
  }
}

/** The turn's values, with the last snapshot's for units that have none. */
function withInherited<T>(
  current: ReadonlyMap<string, T> | undefined,
  last: ReadonlyMap<string, T> | undefined,
  battleState: BasicBattleState,
): Map<string, T> {
  const values = new Map(current);
  for (const { id } of battleState.units) {
    const inherited = last?.get(id);
    if (!values.has(id) && inherited !== undefined) values.set(id, inherited);
  }
  return values;
}

/** The battle as it stands when `turn` ends. */
export function turnEndSnapshot(
  turn: number,
  tracking: TurnTracking,
  last: BattleStateSnapshot | undefined,
  battleState: BasicBattleState,
): BattleStateSnapshot {
  return createSnapshot(
    turn,
    withInherited(tracking.unitArmor.get(turn), last?.armor, battleState),
    withInherited(
      tracking.unitStructure.get(turn),
      last?.structure,
      battleState,
    ),
    withInherited(tracking.unitHeat.get(turn), last?.heat, battleState),
    tracking.unitPosition,
  );
}
