import type {
  CombatLocation,
  ICriticalHitResolvedPayload,
  IEnvironmentalConditions,
  IGameEvent,
  IGameSession,
  IGameState,
  IGameUnit,
  IHexGrid,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { GameEventType } from '@/types/gameplay';
import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import {
  hexagonOf,
  recordOfSize,
  sizeOfGrid,
} from '@/utils/gameplay/boardShape';
import { rollOwedConsciousness } from '@/utils/gameplay/coreConsciousness';
import { type D6Roller, roll2d6 } from '@/utils/gameplay/diceTypes';
import { checkFlawedCooling } from '@/utils/gameplay/flawedCooling';
import { applyEvent } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { searchForMines } from '@/utils/gameplay/minefields/probeSearch';
import {
  hasQuirk,
  UNIT_QUIRK_IDS,
} from '@/utils/gameplay/quirkModifiers/catalog';
import { checkSearchlights } from '@/utils/gameplay/searchlightOrders';
import { type IUnitFall, unitFallEvents } from '@/utils/gameplay/unitFall';
import { entryAt } from '@/utils/indexed';

import {
  DEFAULT_GUNNERY,
  DEFAULT_PILOTING,
} from '../SimulationRunnerConstants';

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
 * apply them to the runner's state and the critical slots of `unitIds`, the
 * units the rule may strike.
 */
export function applyRunnerCombatLog(
  state: IGameState,
  context: IRunnerFallContext,
  unitIds: string | readonly string[],
  write: (log: ICombatLog) => readonly IGameEvent[],
): IGameState {
  const { events, manifestsByUnit } = context;
  const struck = [unitIds].flat().flatMap((id) => {
    const unit = state.units[id];
    if (!unit) return [];
    const manifest = manifestsByUnit?.get(id) ?? unit.criticalSlotManifest;
    return [{ id, unit, manifest }];
  });
  if (struck.length === 0) return state;

  const units = { ...state.units };
  for (const { id, unit, manifest } of struck) {
    if (manifest) units[id] = { ...unit, criticalSlotManifest: manifest };
  }
  const before: IGameState = { ...state, units };
  const written = write(runnerCombatLog(before, context));
  events.push(...written);
  const after = written.map(onTorsoSlots).reduce(applyEvent, before);

  const landed = { ...after.units };
  for (const { id, unit, manifest } of struck) {
    const writtenUnit = entryAt(after.units, id);
    const nextManifest = writtenUnit.criticalSlotManifest;
    if (nextManifest) manifestsByUnit?.set(id, nextManifest);
    if (unit.criticalSlotManifest || !manifest) continue;
    // The side table owns this unit's slots; keep the copy out of its state.
    const { criticalSlotManifest: _slots, ...rest } = writtenUnit;
    landed[id] = rest;
  }
  return { ...after, units: landed };
}

/**
 * A rear hit's critical is in the torso's slots (MegaMek 48fcb2f64 marks rear
 * on the HitData, HitData.java:64). Fold it there; the logged event stays.
 */
function onTorsoSlots(event: IGameEvent): IGameEvent {
  if (event.type !== GameEventType.CriticalHitResolved) return event;
  const payload = event.payload as ICriticalHitResolvedPayload;
  const location = getFrontCombatLocation(payload.location as CombatLocation);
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
      ...recordOfSize(context.grid ? sizeOfGrid(context.grid) : hexagonOf(0)),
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

/**
 * The runner's log as a session, for a rule that appends to one. The runner has
 * no roster; its units carry their own skills.
 */
export function runnerSession(log: ICombatLog): IGameSession {
  return {
    ...log,
    createdAt: '',
    updatedAt: '',
    units: Object.values(log.currentState.units).map(
      (unit): IGameUnit => ({
        id: unit.id,
        name: unit.id,
        side: unit.side,
        unitRef: unit.id,
        pilotRef: unit.id,
        gunnery: unit.gunnery ?? DEFAULT_GUNNERY,
        piloting: unit.piloting ?? DEFAULT_PILOTING,
        unitType: unit.unitType as IGameUnit['unitType'],
        tonnage: unit.tonnage,
      }),
    ),
  };
}

/**
 * The rolls a phase's end calls for on a flawed cooling system, by the rule of
 * a player's battle. Only a 'Mech with the quirk draws dice. The runner asks
 * after movement, weapon fire and physical attacks, not after heat
 * (TWPhaseEndManager.java:162, 211, 244).
 */
export function checkRunnerCooling(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  const quirked = Object.values(state.units)
    .filter((unit) =>
      hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.FLAWED_COOLING),
    )
    .map((unit) => unit.id);
  return applyRunnerCombatLog(state, context, quirked, (log) =>
    checkFlawedCooling(log, () => roll2d6(d6Roller)).events.slice(
      log.events.length,
    ),
  );
}

/** The rolls to stay conscious the end of a phase calls for, as in a player's battle. */
export function rollRunnerConsciousness(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    rollOwedConsciousness(log, d6Roller).events.slice(log.events.length),
  );
}

/**
 * The rolls a phase's end calls for on the lights its hits reached, by the rule
 * of a player's battle. `since` is where the hits not yet rolled for start.
 */
export function checkRunnerSearchlights(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
  since: number,
): IGameState {
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    checkSearchlights(log, () => roll2d6(d6Roller), since).events.slice(
      log.events.length,
    ),
  );
}

/** The end of movement: active probes look for hidden mines, as in a player's battle. */
export function searchRunnerMines(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    searchForMines(log, d6Roller).events.slice(log.events.length),
  );
}
