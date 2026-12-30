import type { DamageFloaterEntry } from '@/components/gameplay/DamageFloater';
import type {
  IAmmoExplosionPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IHeatPayload,
  ILocationDestroyedPayload,
  IMotiveDamagedPayload,
  IPilotHitPayload,
  IPilotWakeUpRolledPayload,
  IConsciousnessRolledPayload,
  IShutdownCheckPayload,
  IStartupAttemptPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import { recordedUnits } from '@/components/gameplay/battleLog/replayLogReasons';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { GameEventType } from '@/types/gameplay';
import {
  getFrontCombatLocation,
  isRearCombatLocation,
  torsoStructureMirror,
} from '@/types/gameplay/CombatLocationHelpers';
import { getHeatTransitionFromPayload } from '@/utils/effects/heatVisualMap';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import { getArmForSideTorso } from '@/utils/gameplay/torsoLoss';

import type { IUnitEventState } from './tokenTypes';

import { EMPTY_EVENT_STATE } from './tokenTypes';

export interface UnitThermalVisualState {
  readonly heat: number;
  readonly hasHeatEvent: boolean;
  readonly isShutdown: boolean;
  readonly startupAttemptId: number | string | null;
  readonly startupSucceeded: boolean;
  readonly ammoExplosionRisk: boolean;
}

const EMPTY_THERMAL_VISUAL_STATE: UnitThermalVisualState = {
  heat: 0,
  hasHeatEvent: false,
  isShutdown: false,
  startupAttemptId: null,
  startupSucceeded: false,
  ammoExplosionRisk: false,
};

/**
 * Whether the viewing side can currently see the unit
 * (`isTokenVisibleToViewer`). Required, so no caller can fail open.
 */
export interface IViewerVisibility {
  readonly visibleToViewer: boolean;
}

/**
 * A damage event records the incoming hit. Overflow can appear again on the
 * next location. For a computer round, count only what each location lost.
 * Earlier hits establish the starting values for this round.
 */
function computerLosses(unitId: string, events: readonly IGameEvent[]) {
  const unit = recordedUnits(events).find((entry) => entry.id === unitId);
  if (!unit?.armorByLocation || !unit.structureByLocation) return;
  const armor = new Map(Object.entries(unit.armorByLocation));
  const structure = new Map(Object.entries(unit.structureByLocation));
  // A severed arm and the other armor arc fall away without taking a
  // hit. Later transfers through them must start from zero.
  function lose(location: string) {
    for (const part of [
      location,
      torsoStructureMirror(location),
      getArmForSideTorso(location),
    ]) {
      if (!part) continue;
      armor.set(part, 0);
      structure.set(part, 0);
    }
  }
  function damage(hit: IDamageAppliedPayload) {
    const { location, armorRemaining, structureRemaining } = hit;
    const front = structure.has('si')
      ? 'si'
      : isRearCombatLocation(location)
        ? getFrontCombatLocation(location)
        : location;
    const shell = armor.get(location) ?? (front === 'si' ? 0 : undefined);
    const internal = structure.get(front);
    armor.set(location, armorRemaining);
    structure.set(front, structureRemaining);
    if (hit.locationDestroyed) lose(location);
    if (shell === undefined || internal === undefined) return hit.damage;
    return (
      Math.max(0, shell - armorRemaining) +
      Math.max(0, internal - structureRemaining)
    );
  }
  return { damage, lose };
}

/**
 * Project a sequence of events into one unit's visual state for the renderers.
 *
 * A unit the viewer can't see (`visibleToViewer: false`) projects only its
 * destruction, and no damage number, hit location, crit or pilot state. The
 * fog filter delivers `UnitDestroyed` only for a unit the viewer knew when it
 * was destroyed, so an unseen destruction is not in `events`.
 */
export function projectEvents(
  unitId: string,
  events: readonly IGameEvent[] | undefined,
  { visibleToViewer }: IViewerVisibility,
  damageRound?: number,
): IUnitEventState {
  if (!events || events.length === 0) return EMPTY_EVENT_STATE;
  if (!visibleToViewer) {
    return isUnitDestroyedIn(unitId, events)
      ? { ...EMPTY_EVENT_STATE, destroyed: true }
      : EMPTY_EVENT_STATE;
  }

  let critCount = 0;
  let pilotHitCount = 0;
  let unconscious = false;
  let stayedAwake = false;
  let rolledAt = '';
  let killed = false;
  let destroyed = false;
  const damageEntries: DamageFloaterEntry[] = [];
  const losses =
    damageRound === undefined ? undefined : computerLosses(unitId, events);

  for (const event of events) {
    switch (event.type) {
      case GameEventType.LocationDestroyed: {
        const p = event.payload as ILocationDestroyedPayload;
        if (p.unitId === unitId) losses?.lose(p.location);
        break;
      }
      case GameEventType.DamageApplied: {
        const p = event.payload as IDamageAppliedPayload;
        if (p.unitId !== unitId) break;
        // Critical effects still read every witnessed event. Only the number
        // in the name tag is limited to this round.
        const amount = losses?.damage(p) ?? p.damage;
        if (
          damageRound === undefined ||
          (event.turn === damageRound && amount > 0)
        ) {
          const variant: DamageFloaterEntry['variant'] =
            p.armorRemaining === 0 ? 'structure' : 'armor';
          const location = damageLocationShortLabel(p.location);
          damageEntries.push({
            id: event.id,
            amount,
            variant,
            ...(location ? { location } : {}),
          });
        }
        // Aerospace criticals are recorded on the damage, not as their own event.
        critCount +=
          p.aerospaceEvents?.filter(
            (e) => e.type === AerospaceEventType.COMPONENT_DESTROYED,
          ).length ?? 0;
        break;
      }
      case GameEventType.MotiveDamaged: {
        const p = event.payload as IMotiveDamagedPayload;
        // A motive roll with no effect is not a hit worth a burst.
        if (p.unitId === unitId && p.severity !== 'none') critCount += 1;
        break;
      }
      case GameEventType.CriticalHitResolved: {
        const p = event.payload as ICriticalHitResolvedPayload;
        if (p.unitId !== unitId) break;
        critCount += 1;
        break;
      }
      case GameEventType.PilotHit: {
        const p = event.payload as IPilotHitPayload;
        if (p.unitId !== unitId) break;
        pilotHitCount += 1;
        if (p.totalWounds >= 6) {
          killed = true;
        } else if (p.consciousnessCheckPassed === false) {
          unconscious = true;
        }
        break;
      }
      case GameEventType.PilotWakeUpRolled: {
        const p = event.payload as IPilotWakeUpRolledPayload;
        if (p.unitId === unitId && p.awake) unconscious = false;
        break;
      }
      case GameEventType.ConsciousnessRolled: {
        const p = event.payload as IConsciousnessRolledPayload;
        if (p.unitId !== unitId) break;
        // Everybody awake in a crew rolls; one who stays awake keeps it going.
        const when = `${event.turn} ${event.phase}`;
        stayedAwake = p.awake || (when === rolledAt && stayedAwake);
        rolledAt = when;
        unconscious = !stayedAwake;
        break;
      }
      case GameEventType.UnitDestroyed: {
        const p = event.payload as IUnitDestroyedPayload;
        if (p.unitId !== unitId) break;
        destroyed = true;
        break;
      }
      default:
        break;
    }
  }

  return {
    critCount,
    pilotHitCount,
    unconscious,
    killed,
    destroyed,
    damageEntries,
  };
}

/**
 * A token's event state under fog. While the unit is visible, its persistent
 * state (pilot unconscious or killed, destroyed) is current information, so
 * it comes from every event, including those it took while unseen. One-shot
 * animations (damage floaters, crit and pilot-wound pulses) come only from
 * `witnessedEvents`, so nothing that happened in fog replays when the unit
 * comes back into view.
 */
export function projectTokenEventState(
  unitId: string,
  events: readonly IGameEvent[] | undefined,
  witnessedEvents: readonly IGameEvent[] | undefined,
  visibility: IViewerVisibility,
  damageRound?: number,
): IUnitEventState {
  const current = projectEvents(unitId, events, visibility, damageRound);
  if (!visibility.visibleToViewer || witnessedEvents === events) return current;
  const witnessed = projectEvents(
    unitId,
    witnessedEvents,
    visibility,
    damageRound,
  );
  return {
    ...witnessed,
    unconscious: current.unconscious,
    killed: current.killed,
    destroyed: current.destroyed,
  };
}

function isUnitDestroyedIn(
  unitId: string,
  events: readonly IGameEvent[],
): boolean {
  return events.some(
    (event) =>
      event.type === GameEventType.UnitDestroyed &&
      (event.payload as IUnitDestroyedPayload).unitId === unitId,
  );
}

/** A unit the viewer can't see projects no heat, shutdown or ammo state. */
export function projectThermalVisualState(
  unitId: string,
  events: readonly IGameEvent[] | undefined,
  { visibleToViewer }: IViewerVisibility,
): UnitThermalVisualState {
  if (!visibleToViewer || !events || events.length === 0) {
    return EMPTY_THERMAL_VISUAL_STATE;
  }

  let heat = 0;
  let hasHeatEvent = false;
  let isShutdown = false;
  let startupAttemptId: number | string | null = null;
  let startupSucceeded = false;
  let ammoExplosionRisk = false;

  for (const event of events) {
    switch (event.type) {
      case GameEventType.HeatGenerated:
      case GameEventType.HeatDissipated: {
        const payload = event.payload as IHeatPayload;
        if (payload.unitId !== unitId) break;
        const transition = getHeatTransitionFromPayload(payload);
        heat = transition.currentHeat;
        hasHeatEvent = true;
        ammoExplosionRisk = transition.ammoExplosionRisk;
        break;
      }
      case GameEventType.ShutdownCheck: {
        const payload = event.payload as IShutdownCheckPayload;
        if (payload.unitId !== unitId) break;
        if (payload.shutdownOccurred) isShutdown = true;
        break;
      }
      case GameEventType.StartupAttempt: {
        const payload = event.payload as IStartupAttemptPayload;
        if (payload.unitId !== unitId) break;
        startupAttemptId = event.id || event.sequence;
        startupSucceeded = payload.success;
        if (payload.success) isShutdown = false;
        break;
      }
      case GameEventType.AmmoExplosion: {
        const payload = event.payload as IAmmoExplosionPayload;
        if (payload.unitId !== unitId) break;
        ammoExplosionRisk = true;
        break;
      }
      default:
        break;
    }
  }

  return {
    heat,
    hasHeatEvent,
    isShutdown,
    startupAttemptId,
    startupSucceeded,
    ammoExplosionRisk,
  };
}

/**
 * A token's heat state under fog. While the unit is visible, heat, shutdown
 * and ammo risk are its current state, so they come from every event; the
 * one-shot startup pulse comes only from `witnessedEvents`.
 */
export function projectTokenThermalState(
  unitId: string,
  events: readonly IGameEvent[] | undefined,
  witnessedEvents: readonly IGameEvent[] | undefined,
  visibility: IViewerVisibility,
): UnitThermalVisualState {
  const current = projectThermalVisualState(unitId, events, visibility);
  if (!visibility.visibleToViewer || witnessedEvents === events) return current;
  const witnessed = projectThermalVisualState(
    unitId,
    witnessedEvents,
    visibility,
  );
  return {
    ...current,
    startupAttemptId: witnessed.startupAttemptId,
    startupSucceeded: witnessed.startupSucceeded,
  };
}
