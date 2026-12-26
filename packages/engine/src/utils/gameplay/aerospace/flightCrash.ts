/**
 * An aircraft that reached altitude 0 without landing: one last try to put it
 * down, or a crash (MegaMek 48fcb2f64 TWGameManager.processCrash, :5882-6170).
 */
import type {
  IAircraftCrashedPayload,
  IGameState,
  IHexGrid,
  IPhysicalDisplacement,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, GameEventType } from '@/types/gameplay';

import { roll2d6, type D6Roller } from '../diceTypes';
import { struckInGroupsEvents } from '../fallOnUnit';
import { createEventBase } from '../gameEvents/base';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { isInBounds } from '../hexGrid';
import { isSmallUnit } from '../infantry/identity';
import { gridForForcedMovement } from '../movement/occupancy';
import { computeValidDisplacement } from '../physicalAttacks/displacementOutcomeValidation';
import { computeDisplacementWithDominoChain } from '../physicalAttacks/displacementValidationCore';
import {
  breaksGear,
  groupsOf,
  landingStrip,
  landingTarget,
  roughLandingDamage,
} from './landing';
import { firstObstacle, groundUnitsAt, isOpenWater } from './runway';
import { engineIsGone } from './state';

/** An aircraft out of control fails its landing by this much (:5958). */
const OUT_OF_CONTROL_MARGIN = 10;

interface ICrashSurroundings {
  readonly grid?: IHexGrid;
  readonly d6Roller: D6Roller;
}

/** Whoever stands where it comes down must make room (:6135-6150). */
function pushAside(
  victims: readonly IUnitGameState[],
  units: IGameState['units'],
  crashed: IUnitGameState,
  grid: IHexGrid,
): readonly IPhysicalDisplacement[] {
  const forced = gridForForcedMovement(grid, units);
  return victims.flatMap((victim) => {
    const to = computeValidDisplacement(
      forced,
      victim.id,
      victim.position,
      crashed.facing,
    );
    return (
      (to &&
        computeDisplacementWithDominoChain({
          grid: forced,
          unitId: victim.id,
          from: victim.position,
          to,
          reason: 'push',
        })) ??
      []
    );
  });
}

/** Append the crash of `unitId`, its damage and what it does to others. */
export function appendAircraftCrash<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  { d6Roller, grid }: ICrashSurroundings,
): Log {
  const { phase, turn, units } = log.currentState;
  const unit = units[unitId];
  if (unit?.combatState?.kind !== 'aero' || unit.destroyed) return log;
  const { state } = unit.combatState;
  // One with VSTOL gear tries it straight down (:5915).
  const vertical = state.spheroid === true || state.vstol === true;
  const strip = landingStrip(unit, vertical ? 'vertical' : 'runway');
  const position = strip.at(-1) ?? unit.position;
  const record = (payload: Omit<IAircraftCrashedPayload, 'unitId'>) =>
    appendEvent(log, {
      ...createEventBase(
        log.id,
        log.events.length,
        GameEventType.AircraftCrashed,
        turn,
        phase,
        unitId,
      ),
      payload: { unitId, ...payload },
    });
  const lose = (crashed: Log) =>
    appendUnitDestroyedEvent(crashed, { turn, phase, unitId, cause: 'damage' });

  if (grid && !isInBounds(grid, position))
    return lose(
      record({ position: unit.position, damage: 0, lost: 'off-map' }),
    );
  // Total Warfare destroys any aircraft that comes down in water (:4179-4191).
  if (grid && isOpenWater(grid, position))
    return lose(record({ position, damage: 0, lost: 'water' }));

  const all = Object.values(units);
  const mayLand =
    unit.pilotConscious &&
    !unit.shutdown &&
    !engineIsGone(state) &&
    (!grid || !firstObstacle(unit, strip, all, grid));
  // The ground breaks its gear before the roll, which counts it (:5944, :5955).
  const gearHit =
    grid !== undefined && breaksGear(unit, state, position, vertical, grid);
  const crashDamage =
    roll2d6(d6Roller).total * 10 * (state.currentVelocity || 2);
  let landing: IAircraftCrashedPayload['landing'];
  let damage = crashDamage;
  if (mayLand && state.outOfControl) {
    damage = OUT_OF_CONTROL_MARGIN * 10;
  } else if (mayLand) {
    const targetNumber = landingTarget(
      unit,
      gearHit ? { ...state, gearHit } : state,
      position,
      vertical,
      grid,
    );
    const roll = roll2d6(d6Roller).total;
    landing = { targetNumber, roll, passed: roll >= targetNumber };
    damage = roughLandingDamage(targetNumber - roll);
  }

  const victims = groundUnitsAt(all, position, unitId);
  const displacements = grid ? pushAside(victims, units, unit, grid) : [];
  let current = record({
    position,
    ...(landing ? { landing } : {}),
    damage,
    ...(displacements.length > 0 ? { displacements } : {}),
    ...(gearHit ? { gearHit } : {}),
  });
  const strike = (
    targetId: string,
    groups: readonly number[],
    table: 'punch' | 'normal',
  ) => {
    current = struckInGroupsEvents(
      current,
      {
        targetId,
        sourceId: unitId,
        groups,
        arc:
          state.spheroid && targetId === unitId
            ? FiringArc.Rear
            : FiringArc.Front,
        fromFront: true,
        table,
      },
      { d6Roller, grid },
    ).reduce(appendEvent, current);
  };
  strike(unitId, groupsOf(damage, 10), 'normal');
  // Anyone below may get away, infantry more easily (:6086-6130).
  for (const victim of victims) {
    if (d6Roller() <= (isSmallUnit(victim) ? 3 : 2)) continue;
    strike(victim.id, groupsOf(Math.floor(crashDamage / 2), 5), 'punch');
  }
  return current;
}

/** Whether the aircraft has come down to the ground without landing. */
export function hasComeDown(unit: IUnitGameState | undefined): boolean {
  return (
    unit?.combatState?.kind === 'aero' &&
    !unit.destroyed &&
    !unit.combatState.state.offMap &&
    unit.combatState.state.airborneState === 'airborne' &&
    unit.combatState.state.altitude <= 0
  );
}
