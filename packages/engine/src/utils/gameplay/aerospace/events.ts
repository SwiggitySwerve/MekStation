/**
 * Aerospace Combat Events
 *
 * Discriminated-union event types emitted by the aerospace combat pipeline.
 * The combat engine is expected to collect these from resolver return values
 * and fan them out onto whatever event bus / replay log is in use.
 */

import type { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';

// ============================================================================
// Event tag enum
// ============================================================================

export enum AerospaceEventType {
  /** SI value changed (usually decreased). */
  SI_REDUCED = 'SIReduced',
  /** Only in old recordings; control rolls are now End phase PSRResolved events. */
  CONTROL_ROLL = 'ControlRoll',
  /** A component / system was destroyed by an aerospace crit. */
  COMPONENT_DESTROYED = 'ComponentDestroyed',
  /** The unit was destroyed. */
  UNIT_DESTROYED = 'UnitDestroyed',
}

// ============================================================================
// Event payloads
// ============================================================================

export interface ISIReducedEvent {
  readonly type: AerospaceEventType.SI_REDUCED;
  readonly unitId: string;
  readonly previousSI: number;
  readonly newSI: number;
  readonly damageApplied: number;
  /** The damage left after the armor, of which half was applied. */
  readonly halvedFrom?: number;
}

export interface IControlRollEvent {
  readonly type: AerospaceEventType.CONTROL_ROLL;
  readonly unitId: string;
  readonly targetNumber: number;
  readonly rollTotal: number;
  readonly dice: readonly [number, number];
  readonly passed: boolean;
  readonly modifier: number;
}

/**
 * What a critical hit struck. `crewStunned` and `catastrophic` are only in
 * recordings made before MegaMek's table.
 */
export type AerospaceComponent =
  | 'crew'
  | 'fcs'
  | 'weapon'
  | 'controlSurfaces'
  | 'sensor'
  | 'bomb'
  | 'engine'
  | 'fuel'
  | 'avionics'
  | 'gear'
  | 'heatSink'
  | 'cargo'
  | 'dockCollar'
  | 'door'
  | 'kfBoom'
  | 'lifeSupport'
  | 'leftThruster'
  | 'rightThruster'
  | 'crewStunned'
  | 'catastrophic';

export interface IComponentDestroyedEvent {
  readonly type: AerospaceEventType.COMPONENT_DESTROYED;
  readonly unitId: string;
  readonly component: AerospaceComponent;
  readonly arc?: AerospaceArc;
  /** The gun a `weapon` result destroyed; absent when the arc had none. */
  readonly weaponId?: string;
  readonly weaponName?: string;
  /**
   * A `controlSurfaces` result that only calls for a control roll. One
   * recorded without it also cost a point of thrust.
   */
  readonly noLastingDamage?: true;
}

export interface IUnitDestroyedEvent {
  readonly type: AerospaceEventType.UNIT_DESTROYED;
  readonly unitId: string;
  readonly cause:
    | 'si_zero'
    | 'catastrophic_crit'
    | 'engine_destroyed'
    | 'fuel_explosion';
}

/** Union of all aerospace combat events. */
export type AerospaceEvent =
  | ISIReducedEvent
  | IControlRollEvent
  | IComponentDestroyedEvent
  | IUnitDestroyedEvent;
