import type {
  CombatLocation,
  ICriticalHitResolvedPayload,
  IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { GameEventType } from '@/types/gameplay';
import { normalizeLocation } from '@/utils/gameplay/criticalHitResolution/manifest';
import { applyEvent } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { type IUnitFall, unitFallEvents } from '@/utils/gameplay/unitFall';
import { entryAt } from '@/utils/indexed';

/** What the runner keeps beside its state and a fall needs to read. */
export interface IRunnerFallContext {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly grid?: IHexGrid;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
}

/**
 * Drop a unit in the simulation runner. The shared fall owner writes the
 * events; the runner logs them and applies them to its own state.
 */
export function applyRunnerUnitFall(
  state: IGameState,
  context: IRunnerFallContext,
  fall: Omit<IUnitFall, 'grid'>,
): IGameState {
  return applyRunnerCombatLog(state, context, fall.unitId, (log) =>
    unitFallEvents(log, { ...fall, grid: context.grid }),
  );
}

/**
 * Let a shared rule write events against the runner's log, then log them and
 * apply them to the runner's state and the unit's critical slots.
 */
export function applyRunnerCombatLog(
  state: IGameState,
  context: IRunnerFallContext,
  unitId: string,
  write: (log: ICombatLog) => readonly IGameEvent[],
  /** Other units the rule may damage; their slots are read and kept too. */
  otherUnitIds: readonly string[] = [],
): IGameState {
  const { events, manifestsByUnit } = context;
  const unit = state.units[unitId];
  if (!unit) return state;

  const ids = [unitId, ...otherUnitIds.filter((id) => id !== unitId)];
  const units = { ...state.units };
  /** Units whose slots the side table owns; the copy stays out of their state. */
  const borrowed: string[] = [];
  for (const id of ids) {
    const held = units[id];
    const slots = manifestsByUnit?.get(id);
    if (!held || !slots) continue;
    if (!held.criticalSlotManifest) borrowed.push(id);
    units[id] = { ...held, criticalSlotManifest: slots };
  }
  const before: IGameState = { ...state, units };
  const written = write(runnerCombatLog(before, context));
  events.push(...written);
  const after = written.map(onTorsoSlots).reduce(applyEvent, before);

  for (const id of ids) {
    const slots = after.units[id]?.criticalSlotManifest;
    if (slots) manifestsByUnit?.set(id, slots);
  }
  if (borrowed.length === 0) return after;
  const kept = { ...after.units };
  for (const id of borrowed) {
    const { criticalSlotManifest: _slots, ...rest } = entryAt(kept, id);
    kept[id] = rest;
  }
  return { ...after, units: kept };
}

/**
 * A rear hit's critical is in the torso's slots (MegaMek 48fcb2f64 marks rear
 * on the HitData, HitData.java:64). Fold it there; the logged event stays.
 */
function onTorsoSlots(event: IGameEvent): IGameEvent {
  if (event.type !== GameEventType.CriticalHitResolved) return event;
  const payload = event.payload as ICriticalHitResolvedPayload;
  const location = normalizeLocation(payload.location as CombatLocation);
  return { ...event, payload: { ...payload, location } };
}

/**
 * The runner's log and state in the shape the shared fall owner appends to.
 * The runner keeps the two in step itself, so the state is stamped as the
 * outcome of this copy of the log. The copy is dropped with the rule.
 */
export function runnerCombatLog(
  state: IGameState,
  context: IRunnerFallContext,
): ICombatLog {
  const events = [...context.events];
  const currentState = { ...state };
  stampFoldRevision(currentState, events);
  return {
    id: context.gameId,
    config: {
      mapRadius: context.grid?.config.radius ?? 0,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: context.optionalRules ?? [],
      ...(context.environmentalConditions
        ? { environmentalConditions: context.environmentalConditions }
        : {}),
    },
    events,
    currentState,
  };
}
