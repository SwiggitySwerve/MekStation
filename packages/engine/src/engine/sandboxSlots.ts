/**
 * The places of the two forces of a sandbox battle, and bringing the unit of
 * one back or taking it off the map. A unit comes back as its next spare
 * (`spareUnits.ts`) by the arrival event, so nothing new is recorded.
 */
import type {
  IGameSession,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';
import type { IUnitArrivedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { Facing, GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { c3RolesForUnit } from '@/utils/gameplay/c3Network/automaticFormation';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { deriveState } from '@/utils/gameplay/gameState';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { groundOccupantsByHex } from '@/utils/gameplay/movement/occupancy';
import { isSpare, slotOfUnit } from '@/utils/gameplay/spareUnits';
import { startNeeds } from '@/utils/gameplay/startHexes';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { InteractiveSession } from './InteractiveSession';

/** One place in a force. Its unit changes when it is spawned again. */
export interface ISandboxSlot {
  /** Id of the first unit in this place. */
  readonly slot: string;
  readonly side: 'player' | 'opponent';
  readonly unitId: string;
  /** Waiting copies, next one first. Empty for a unit with C3. */
  readonly spares: readonly string[];
  /** Off after the player removed it. A unit that retreated stays away too. */
  readonly wanted: boolean;
}

/** Places of a force with the unit now in each. Worked out from the session alone. */
export function sandboxSlots(
  session: IGameSession,
  removed: ReadonlySet<string>,
): readonly ISandboxSlot[] {
  const { reinforcements = {} } = session.currentState;
  const places = Map.groupBy(session.units, ({ id }) => slotOfUnit(id));
  return Array.from(places, ([slot, units]) => {
    const waits = (id: string) => {
      const held = reinforcements[id];
      return held !== undefined && isSpare(held);
    };
    // Spares come in their order, so the last one not waiting is the newest.
    const current = units.filter(({ id }) => !waits(id)).at(-1)!;
    return {
      slot,
      side: current.side === GameSide.Player ? 'player' : 'opponent',
      unitId: current.id,
      spares: units.flatMap(({ id }) => (waits(id) ? [id] : [])),
      wanted:
        !removed.has(slot) &&
        !battleUnit(session.currentState, current.id)?.hasRetreated,
    };
  });
}

/** Hexes where this spare may stand now. */
export function spareHexes(
  battle: InteractiveSession,
  spareId: string,
): readonly IHexCoordinate[] {
  const session = battle.getSession();
  const { units, reinforcements } = session.currentState;
  const held = reinforcements?.[spareId];
  const unit = session.units.find(({ id }) => id === spareId);
  if (!held || !unit) return [];
  const grid = battle.getGrid();
  const needs = startNeeds(grid, unit, held.unit);
  const taken = groundOccupantsByHex(units, undefined, grid);
  return Array.from(grid.hexes.values(), ({ coord }) => coord).filter(
    (hex) =>
      needs
        .cells(hex)
        .every(
          (cell) =>
            grid.hexes.has(coordToKey(cell)) && !taken.has(coordToKey(cell)),
        ) && needs.allows(hex),
  );
}

const nameOf = (session: IGameSession, unitId: string): string =>
  session.units.find(({ id }) => id === unitId)!.name;

/** The unit of a place as it is now: on the map, aboard another, or gone. */
function currentUnit(
  session: IGameSession,
  slot: ISandboxSlot,
): { readonly now: ISandboxSlot; readonly unit: IUnitGameState } {
  const now = sandboxSlots(session, new Set()).find(
    (each) => each.slot === slot.slot,
  )!;
  return { now, unit: battleUnit(session.currentState, now.unitId)! };
}

/**
 * The allowed hex nearest to where the first unit of the place started, equal
 * distances by `q`, then `r`.
 */
function nearestHome(
  session: IGameSession,
  slot: string,
  hexes: readonly IHexCoordinate[],
): IHexCoordinate | undefined {
  const home = deriveState(session.id, session.events.slice(0, 1)).units[slot]!
    .position;
  return hexes.toSorted(
    (a, b) =>
      hexDistance(a, home) - hexDistance(b, home) || a.q - b.q || a.r - b.r,
  )[0];
}

/** Brings the next spare of a place in. Returns a sentence when it cannot. */
export function respawn(
  battle: InteractiveSession,
  slot: ISandboxSlot,
  at?: IHexCoordinate,
): string | undefined {
  const session = battle.getSession();
  const { status, turn, phase } = session.currentState;
  if (status !== GameStatus.Active) return 'This battle is not in play.';
  const { now, unit } = currentUnit(session, slot);
  const name = nameOf(session, now.unitId);
  if (getUnitOperability(unit).onField)
    return `${name} is still in the battle.`;
  const [spare] = now.spares;
  if (!spare)
    return c3RolesForUnit(unit).length > 0
      ? `${name} is linked by C3 and has no spares.`
      : `No spares are left for ${name}. Reset the battle to get them back.`;
  const hexes = spareHexes(battle, spare);
  const position = at
    ? hexes.find((hex) => coordToKey(hex) === coordToKey(at))
    : nearestHome(session, now.slot, hexes);
  if (!position)
    return at
      ? `${name} cannot stand there.`
      : `No free hex is left for ${name}.`;
  const payload: IUnitArrivedPayload = {
    unitId: spare,
    position,
    facing: now.side === 'player' ? Facing.North : Facing.South,
    turn,
  };
  battle.appendEvent({
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.UnitArrived,
      turn,
      phase,
      spare,
    ),
    payload,
  });
  return undefined;
}

/**
 * Takes the unit of a place off the map. Returns a sentence when it cannot. A
 * unit that is already gone needs no correction.
 */
export function takeAway(
  battle: InteractiveSession,
  slot: ISandboxSlot,
): string | undefined {
  const { now, unit } = currentUnit(battle.getSession(), slot);
  if (!getUnitOperability(unit).onField) return undefined;
  const session = battle.getSession();
  if (session.currentState.passengers?.[now.unitId])
    return `${nameOf(session, now.unitId)} is aboard another unit.`;
  if (session.currentState.below?.[now.unitId])
    return `${nameOf(session, now.unitId)} is in a tunnel.`;
  const correction = { family: 'rescue', unitId: now.unitId } as const;
  const refusal = battle.getGmCorrectionRefusal(correction);
  if (!refusal) battle.applyGmCorrection(correction);
  return refusal;
}
