import {
  GameEventType,
  GamePhase,
  type IFacingChangedPayload,
  type IAttackerState,
  type IGameEvent,
  type IGameState,
  type IGameUnit,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { resolveEventsForState } from './attackResolutionLifecycle';
import { getGameCreatedPayload } from './eventPayloads';
import { platoonSecondary } from './infantry/ranged';

export interface IRecordedFiringFacts {
  readonly infantrySecondary?: IAttackerState['infantrySecondary'];
  readonly turretPivotedThisTurn?: true;
}
export type RecordedFiringFacts = Readonly<
  Record<string, IRecordedFiringFacts>
>;

/** Read immutable loadouts at the command boundary. Never put catalog data
 * into the fold of an existing recording. BLKInfantryFile.java:131-155. */
export function recordedFiringFacts(
  state: IGameState | null | undefined,
  explicitEvents?: readonly IGameEvent[],
  roster?: readonly IGameUnit[],
): RecordedFiringFacts | undefined {
  const events = resolveEventsForState(state, explicitEvents);
  const units =
    roster ?? (events?.[0] && getGameCreatedPayload(events[0])?.units);
  let facts: Record<string, IRecordedFiringFacts> | undefined;
  for (const unit of Array.isArray(units) ? units : []) {
    if (!unit || typeof unit.id !== 'string') continue;
    const secondary = platoonSecondary(unit);
    if (!secondary) continue;
    facts ??= Object.create(null) as Record<string, IRecordedFiringFacts>;
    facts[unit.id] = { infantrySecondary: secondary };
  }
  // Changing a vehicle's secondary facing in the attack phase records a
  // turret pivot. Turning back does not undo the pivot. Movement of the
  // chassis and old turns are irrelevant, including if the unit stands still.
  if (!state) return facts;
  for (let index = events.length - 1; index >= 0; index--) {
    const event = itemAt(events, index);
    if (event.turn < state.turn) break;
    if (
      event.turn !== state.turn ||
      event.phase !== GamePhase.WeaponAttack ||
      event.type !== GameEventType.FacingChanged
    )
      continue;
    const data = event.payload as IFacingChangedPayload;
    if (
      data.secondaryFacing === undefined ||
      data.facing !== undefined ||
      data.torsoTwist !== undefined ||
      state.units[data.unitId]?.combatState?.kind !== 'vehicle'
    )
      continue;
    facts ??= Object.create(null) as Record<string, IRecordedFiringFacts>;
    facts[data.unitId] = { turretPivotedThisTurn: true };
  }
  return facts;
}
