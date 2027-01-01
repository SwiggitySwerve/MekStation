import { VehicleLocation } from '@/types/construction/UnitLocation';
/**
 * What poisonous air does to those who stay out in it: past 30 turns a platoon
 * loses 1D6 every turn, past 90 the crew of an unsealed vehicle dies (MegaMek
 * 48fcb2f64 TaintedAtmosphereHandler.java:221-318). Older battles, whose
 * opening does not let bad air in, wear nobody down.
 */
import {
  GameEventType,
  GamePhase,
  type IGameSession,
  type IGameState,
  type IPhaseChangedPayload,
  type IUnitCameUpPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { hitPlatoon } from './battlearmor/swarmDislodge';
import { builtClass, isInside, standingBuildingOf } from './buildingShelter';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { applyEvent } from './gameState/eventDispatch';
import { createInitialGameState } from './gameState/initialization';
import { harmCrew } from './hullBreach';
import { terrainStringFromFeatures } from './terrainEncoding';
import { unitsPresent } from './transport/passengers';

const PLATOON_TURNS = 30;
const VEHICLE_TURNS = 90;
const HARDENED = 4;

/** The log as it stood at one moment. */
type IMoment = Pick<IGameSession, 'events' | 'currentState'>;

/** The turns a unit can stay out in this air, or undefined when it can for ever. */
function turnsItLasts(unit: IUnitGameState): number | undefined {
  const { taint, taintKind } = unit.airConditions ?? {};
  if (!taint || taintKind !== 'poison') return undefined;
  if (unit.combatState?.kind === 'platoon') return PLATOON_TURNS;
  return unit.combatState?.kind === 'vehicle' && unit.airSeal === 'none'
    ? VEHICLE_TURNS
    : undefined;
}

/**
 * Whether the bad air cannot reach the unit (`isShelteredFromAtmosphere`,
 * TaintedAtmosphereRules.java:316-321): aboard, its vehicle is sealed;
 * otherwise it is inside a hardened building.
 */
export function isShelteredFromAir(
  log: IMoment,
  unit: IUnitGameState,
): boolean {
  const ride = log.currentState.passengers?.[unit.id];
  if (ride) return log.currentState.units[ride.carrierId]?.airSeal !== 'none';
  const building = standingBuildingOf(
    terrainStringFromFeatures(
      airborneTerrainFeaturesFromSession(log, unit.position),
    ),
  );
  return (
    building !== undefined &&
    isInside(unit, building.level) &&
    builtClass(log.events, unit.position, building.constructionFactor) ===
      HARDENED
  );
}

/**
 * How many earlier End Phases found each of the units sheltered. The bad air
 * does not reach into a tunnel, so the turn a unit comes up counts as well.
 */
function turnsSheltered(
  { id, events }: IGameSession,
  unitIds: readonly string[],
): ReadonlyMap<string, number> {
  const turns = new Map<string, number>();
  const cameUp = new Set<string>();
  let state: IGameState = createInitialGameState(id);
  for (const [index, event] of events.entries()) {
    if (
      event.type === GameEventType.PhaseChanged &&
      (event.payload as IPhaseChangedPayload).fromPhase === GamePhase.End
    ) {
      const then = { events: events.slice(0, index), currentState: state };
      const present = unitsPresent(state);
      for (const unitId of unitIds) {
        const unit = present[unitId];
        if (
          state.below?.[unitId] ||
          cameUp.has(unitId) ||
          (unit && isShelteredFromAir(then, unit))
        )
          turns.set(unitId, (turns.get(unitId) ?? 0) + 1);
      }
      cameUp.clear();
    }
    if (event.type === GameEventType.UnitCameUp)
      cameUp.add((event.payload as IUnitCameUpPayload).unitId);
    state = applyEvent(state, event);
  }
  return turns;
}

/** The End Phase in poisonous air. */
export function resolveAirExposure(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  const { turn } = session.currentState;
  // Those aboard a vehicle are exposed with it (TaintedAtmosphereHandler.java:231).
  const due = Object.values(unitsPresent(session.currentState)).filter(
    (unit) =>
      !unit.destroyed &&
      !unit.hasRetreated &&
      turn > (turnsItLasts(unit) ?? turn) &&
      !isShelteredFromAir(session, unit),
  );
  if (due.length === 0) return session;
  const sheltered = turnsSheltered(
    session,
    due.map(({ id }) => id),
  );
  let next = session;
  for (const unit of due) {
    if (turn - (sheltered.get(unit.id) ?? 0) <= turnsItLasts(unit)!) continue;
    next =
      unit.combatState?.kind === 'platoon'
        ? hitPlatoon(next, unit.id, d6Roller(), d6Roller, true)
        : appendUnitDestroyedEvent(
            harmCrew(next, unit.id, VehicleLocation.FRONT, 'crew_killed'),
            {
              turn,
              phase: next.currentState.phase,
              unitId: unit.id,
              cause: 'damage',
            },
          );
  }
  return next;
}
