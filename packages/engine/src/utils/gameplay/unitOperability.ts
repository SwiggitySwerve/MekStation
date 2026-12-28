import { GamePhase, type IUnitGameState } from '@/types/gameplay';

import { aircraftSitsOut } from './aerospace/flightStatus';
import { swarmSitsOutPhase } from './battlearmor/swarm';
import { grappleSitsOutPhase } from './chainWhipHold';
import { demolitionSitsOutPhase } from './demolitionState';
import { clearingTakesAttacks } from './movement/jamClearingMove';

/**
 * How a unit left the battle without being destroyed. MegaMek removes an
 * ejected unit as a salvageable wreck (`REMOVE_EJECTED`), a retreated unit
 * with `REMOVE_IN_RETREAT` and a squad carried off by a fleeing unit with
 * `REMOVE_CAPTURED`; destruction is tracked by `destroyed`.
 */
export type UnitExitReason = 'ejected' | 'retreated' | 'captured';

/**
 * One read of a unit's operability flags. The call sites differ on purpose,
 * so each picks the level it means:
 * - `onField`: still in the fight (not destroyed, retreated or ejected).
 *   Targeting and side-survival checks use this.
 * - `crewActive`: on the field with a pilot who is not unconscious.
 * - `canAct`: crew active, not shut down and not off its host this turn
 *   (Entity.java:2297). Action queues use this.
 */
interface IUnitOperability {
  readonly exitReason: UnitExitReason | null;
  readonly onField: boolean;
  readonly crewActive: boolean;
  readonly canAct: boolean;
}

export function getUnitExitReason(
  unit: Pick<IUnitGameState, 'hasEjected' | 'hasRetreated' | 'capturedBy'>,
): UnitExitReason | null {
  if (unit.hasEjected === true) return 'ejected';
  if (unit.hasRetreated !== true) return null;
  return unit.capturedBy === undefined ? 'retreated' : 'captured';
}

/**
 * Where a unit stands relative to the battle. `exited` keeps `destroyed`
 * because nothing gates a damage event on an exited unit, so eject then
 * destroyed leaves both flags set; the stored facts are not collapsed.
 */
export type UnitStanding =
  | { readonly kind: 'onField' }
  | {
      readonly kind: 'exited';
      readonly reason: UnitExitReason;
      readonly destroyed: boolean;
    }
  | { readonly kind: 'destroyed' };

/**
 * The lifecycle flags as one read. Only the exit state is a union. Shutdown,
 * consciousness and the declared retreat or withdrawal are independent of it
 * and of each other, so they stay separate booleans and no precedence is
 * imposed between them. Computed from the stored flags, never stored.
 * `empShutdownTurns` is deliberately not part of it; the heat-startup gate
 * (`shutdownStartup.ts`) is its reader.
 */
interface IUnitLifecycle {
  readonly standing: UnitStanding;
  /** `pilotConscious !== false`: a missing flag reads as conscious. */
  readonly crewConscious: boolean;
  readonly shutdown: boolean;
  readonly retreating: boolean;
  readonly withdrawing: boolean;
}

export function getUnitLifecycle(unit: IUnitGameState): IUnitLifecycle {
  // The exit reason comes from getUnitExitReason, which already ranks
  // ejected above retreated.
  const reason = getUnitExitReason(unit);
  const standing: UnitStanding =
    reason !== null
      ? { kind: 'exited', reason, destroyed: Boolean(unit.destroyed) }
      : unit.destroyed
        ? { kind: 'destroyed' }
        : { kind: 'onField' };
  return {
    standing,
    crewConscious: unit.pilotConscious !== false,
    shutdown: Boolean(unit.shutdown),
    retreating: Boolean(unit.isRetreating),
    withdrawing: Boolean(unit.isWithdrawing),
  };
}

export function getUnitOperability(unit: IUnitGameState): IUnitOperability {
  const { standing, crewConscious, shutdown } = getUnitLifecycle(unit);
  const onField = standing.kind === 'onField';
  const crewActive = onField && crewConscious;
  return {
    exitReason: standing.kind === 'exited' ? standing.reason : null,
    onField,
    crewActive,
    canAct: crewActive && !shutdown && !unit.cameOffHost,
  };
}

/**
 * Whether a unit takes a slot in the current phase's activation order. A unit
 * shut down on purpose takes one in the movement phase, to start up
 * (Entity.java:11950-11961); without `phase` it takes none.
 */
export function isPhaseActivationEligible(
  unit: IUnitGameState | undefined,
  phase?: GamePhase,
): unit is IUnitGameState {
  return Boolean(
    unit &&
    !unit.destroyed &&
    (!unit.shutdown ||
      (unit.manualShutdown === true && phase === GamePhase.Movement)) &&
    !unit.hasRetreated &&
    !unit.hasEjected &&
    unit.pilotConscious &&
    !unit.cameOffHost &&
    // Clearing a jam takes the unit's fire and its physical attack
    // (TWRulesWeapons.java:55, TWRulesGame.java:72-77).
    !(
      clearingTakesAttacks(unit) &&
      (phase === GamePhase.WeaponAttack || phase === GamePhase.PhysicalAttack)
    ) &&
    !swarmSitsOutPhase(unit, phase) &&
    !demolitionSitsOutPhase(unit, phase) &&
    !grappleSitsOutPhase(unit, phase) &&
    !aircraftSitsOut(unit, phase),
  );
}
