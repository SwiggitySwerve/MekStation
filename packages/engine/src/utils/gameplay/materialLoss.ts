/**
 * What a battle cost each unit, read by replaying its log: the armor and
 * structure points it lost, and the damage that destroyed nothing.
 */
import type { IGameEvent, IGameState, IUnitGameState } from '@/types/gameplay';

import {
  isRearCombatLocation,
  sumLocationValues,
} from '@/types/gameplay/CombatLocationHelpers';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import { damageCreditsByEvent } from './combatStatistics';
import { getDamageAppliedPayload } from './eventPayloads';
import { applyEvent, createInitialGameState } from './gameState';

export interface IUnitMaterialLoss {
  readonly armorLost: number;
  readonly structureLost: number;
  /** Damage beyond what was left to destroy, or stopped by special armor. */
  readonly excessDamage: number;
  /** The part of the lost points that went with a severed location. */
  readonly tornOff: number;
}

interface ISheetPoints {
  readonly armor: number;
  readonly structure: number;
}

/** A torso's two armor arcs share one structure pool, stored under both. */
function sheetPoints({
  armor,
  structure,
}: Pick<IUnitGameState, 'armor' | 'structure'>): ISheetPoints {
  return {
    armor: sumLocationValues(armor),
    structure: sumLocationValues(
      Object.fromEntries(
        Object.entries(structure).filter(
          ([location]) => !isRearCombatLocation(location),
        ),
      ),
    ),
  };
}

/** Losses can be read only where the unit's sheet has the location that was hit. */
function sheetHolds(unit: IUnitGameState, location: string): boolean {
  return (
    unit.combatState?.kind === 'aero' ||
    Object.hasOwn(unit.armor, location) ||
    Object.hasOwn(unit.structure, location)
  );
}

/**
 * Losses of every unit whose opening condition and hits the log records. A
 * unit is left out, never shown as unharmed, when either is missing: an older
 * log without an opening, or a native unit that does not track armor points.
 * A log that cannot be replayed gives no losses at all. `openingState` stands
 * in for the opening of a player's copy, which has no seed to replay from.
 */
export function projectMaterialLosses(
  events: readonly IGameEvent[],
  openingState?: IGameState,
): ReadonlyMap<string, IUnitMaterialLoss> {
  try {
    return replayLosses(events, openingState);
  } catch {
    return new Map();
  }
}

function replayLosses(
  events: readonly IGameEvent[],
  openingState: IGameState | undefined,
): ReadonlyMap<string, IUnitMaterialLoss> {
  const opening = new Map<string, ISheetPoints>();
  const unreadable = new Set<string>();
  const hits = new Map<string, { excess: number; tornOff: number }>();
  const credits = damageCreditsByEvent(events);
  let state = openingState ?? createInitialGameState(events[0]?.gameId ?? '');

  for (const event of events) {
    if (openingState && event.type === GameEventType.GameCreated) continue;
    const payload = getDamageAppliedPayload(event);
    const before = payload ? state.units[payload.unitId] : undefined;
    state = applyEvent(state, event);
    for (const unit of Object.values(state.units))
      if (!opening.has(unit.id)) opening.set(unit.id, sheetPoints(unit));
    if (!payload) continue;
    const after = state.units[payload.unitId];
    if (!before || !after || !sheetHolds(before, payload.location)) {
      unreadable.add(payload.unitId);
      continue;
    }
    const was = sheetPoints(before);
    const is = sheetPoints(after);
    const lost = was.armor - is.armor + (was.structure - is.structure);
    const net = credits.get(event)?.damage ?? payload.damage;
    const row = hits.get(payload.unitId) ?? { excess: 0, tornOff: 0 };
    hits.set(payload.unitId, {
      excess: row.excess + Math.max(0, net - lost),
      tornOff: row.tornOff + Math.max(0, lost - net),
    });
  }

  const losses = new Map<string, IUnitMaterialLoss>();
  for (const [unitId, start] of opening) {
    const unit = state.units[unitId];
    if (!unit || unreadable.has(unitId)) continue;
    if (start.armor + start.structure <= 0) continue;
    const end = sheetPoints(unit);
    const { excess, tornOff } = hits.get(unitId) ?? { excess: 0, tornOff: 0 };
    losses.set(unitId, {
      armorLost: Math.max(0, start.armor - end.armor),
      structureLost: Math.max(0, start.structure - end.structure),
      excessDamage: excess,
      tornOff,
    });
  }
  return losses;
}
