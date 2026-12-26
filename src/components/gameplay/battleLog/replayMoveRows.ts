import type {
  IAircraftCrashedPayload,
  IGameEvent,
  ILegAttackResolvedPayload,
  IMotiveDamagedPayload,
  IMotivePenaltyAppliedPayload,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IPhysicalAttackResolvedPayload,
  IPilotHitPayload,
  IPSRResolvedPayload,
  ISwarmAttachedPayload,
  ISwarmDamagePayload,
  ISwarmDismountedPayload,
  IUnitDestroyedPayload,
  IUnitFellPayload,
  IUnitStoodPayload,
  IVehicleImmobilizedPayload,
} from '@/types/gameplay';

import {
  DISMOUNTED_BY,
  IMMOBILIZED_BY,
} from '@/components/gameplay/EventLogDisplay.conditionText';
import {
  movedText,
  STOPPED,
} from '@/components/gameplay/EventLogDisplay.formatters';
import {
  boosterCheckName,
  checkName,
} from '@/components/gameplay/pilotingReadout';
import { rollComparison } from '@/components/gameplay/rollReadout';
import { GameEventType, PSRTrigger } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';

import type { IReplayLogUnit, RowParts } from './replayLogRows';

import {
  aftermath,
  damageAt,
  fallAfter,
  finite,
  type IAftermath,
  isMoveDamage,
} from './replayLogFolds';
import { checkReasons } from './replayLogReasons';

/** A row over a run of events: the event it is worded by and the last it tells. */
interface IRunRow {
  readonly index: number;
  readonly last: number;
  readonly parts: RowParts;
  /** Events whose sentences the row's tooltip tells. */
  readonly told: readonly number[];
}

/**
 * Whom the unit's chain whip still held before `index`. Spending movement
 * points lets go (`releaseChainWhipOnMove`); the move's event does not say so.
 */
function whipHeldBefore(
  events: readonly IGameEvent[],
  index: number,
  holderId: string,
): string | undefined {
  const gone = new Set<string>();
  for (let i = index - 1; i >= 0; i--) {
    const { type, payload } = events[i];
    if (type === GameEventType.UnitDestroyed)
      gone.add((payload as IUnitDestroyedPayload).unitId);
    if (type === GameEventType.MovementDeclared) {
      const move = payload as IMovementDeclaredPayload;
      if (move.unitId === holderId && move.mpUsed > 0) return undefined;
    }
    if (type !== GameEventType.PhysicalAttackResolved) continue;
    const melee = payload as IPhysicalAttackResolvedPayload;
    if (melee.attackerId !== holderId || !melee.chainWhipGrapple) continue;
    return melee.hit && !gone.has(melee.targetId) ? melee.targetId : undefined;
  }
  return undefined;
}

/**
 * The short row of one event about a move, a check, a vehicle's motive system
 * or a squad on a unit. Nothing for an event without enough to say.
 */
export function moveRowParts(
  events: readonly IGameEvent[],
  index: number,
  unit: (id: unknown) => IReplayLogUnit | undefined,
): RowParts | undefined {
  const event = events[index];
  switch (event.type) {
    case GameEventType.MovementDeclared: {
      const move = event.payload as IMovementDeclaredPayload;
      if (!finite(move.mpUsed)) return undefined;
      const freed =
        move.mpUsed > 0
          ? whipHeldBefore(events, index, move.unitId)
          : undefined;
      return {
        icon: 'movement',
        actor: unit(move.unitId),
        text: freed
          ? `${movedText(move)} · chain whip lets go`
          : movedText(move),
        ...(freed && { target: unit(freed) }),
        result: move.flight
          ? `Velocity ${move.flight.velocity} Altitude ${move.flight.altitude}`
          : move.mpUsed > 0
            ? `${move.mpUsed} MP`
            : undefined,
      };
    }
    case GameEventType.MovementInterrupted: {
      const stop = event.payload as IMovementInterruptedPayload;
      return {
        icon: 'movement',
        actor: unit(stop.unitId),
        text: STOPPED[stop.cause],
        result: finite(stop.hexesMoved)
          ? plural(stop.hexesMoved, 'hex', 'hexes')
          : undefined,
      };
    }
    case GameEventType.PSRResolved: {
      const check = event.payload as IPSRResolvedPayload;
      if (typeof check.passed !== 'boolean') return undefined;
      const name = checkName(check.reasonCode, check.reason);
      const roll = finite(check.targetNumber)
        ? rollComparison(check.roll, check.targetNumber).trim()
        : '';
      return {
        icon: 'status',
        actor: unit(check.unitId),
        // The dice say that a booster's row is a check.
        text: boosterCheckName(check.reasonCode)
          ? name.replace(/ check$/, '')
          : check.reasonCode === PSRTrigger.LegDestroyed
            ? `${name} · leg destroyed`
            : name,
        result: [
          roll,
          ...checkReasons(events, check),
          check.passed ? 'Passed' : 'Failed',
          check.altitudeLost ? `Altitude -${check.altitudeLost}` : '',
        ]
          .filter(Boolean)
          .join(' '),
        muted: check.passed,
      };
    }
    case GameEventType.AircraftCrashed: {
      const crash = event.payload as IAircraftCrashedPayload;
      if (!finite(crash.damage)) return undefined;
      const { landing } = crash;
      const damage = crash.damage > 0 ? `Damage ${crash.damage}` : '';
      return {
        icon: 'movement',
        actor: unit(crash.unitId),
        text: landing?.passed ? 'Landed' : 'Crashed',
        result:
          [
            landing
              ? rollComparison(landing.roll, landing.targetNumber).trim()
              : '',
            crash.lost ? 'destroyed' : damage,
          ]
            .filter(Boolean)
            .join(' ') || undefined,
      };
    }
    case GameEventType.UnitStood: {
      const stood = event.payload as IUnitStoodPayload;
      return {
        icon: 'movement',
        actor: unit(stood.unitId),
        text: 'Stood up',
        result: stood.automaticSuccessReason
          ? undefined
          : rollComparison(stood.roll, stood.targetNumber).trim() || undefined,
      };
    }
    case GameEventType.UnitStuck:
      return {
        icon: 'movement',
        actor: unit((event.payload as { unitId?: string }).unitId),
        text: 'Stuck',
      };
    case GameEventType.MotiveDamaged: {
      const hit = event.payload as IMotiveDamagedPayload;
      if (!hit.severity) return undefined;
      return {
        icon: 'critical',
        actor: unit(hit.unitId),
        text:
          hit.severity === 'none'
            ? 'Motive system hit, no effect'
            : `Motive system hit: ${hit.severity}`,
        result: hit.mpPenalty > 0 ? `-${hit.mpPenalty} MP` : undefined,
        muted: hit.severity === 'none',
      };
    }
    case GameEventType.MotivePenaltyApplied: {
      const slowed = event.payload as IMotivePenaltyAppliedPayload;
      if (!finite(slowed.previousCruiseMP, slowed.newCruiseMP))
        return undefined;
      return {
        icon: 'critical',
        actor: unit(slowed.unitId),
        text: 'Slowed',
        result: `${slowed.previousCruiseMP} → ${slowed.newCruiseMP} MP`,
      };
    }
    case GameEventType.VehicleImmobilized: {
      const stopped = event.payload as IVehicleImmobilizedPayload;
      return {
        icon: 'critical',
        actor: unit(stopped.unitId),
        text: 'Immobilized',
        result: IMMOBILIZED_BY[stopped.cause],
      };
    }
    case GameEventType.SwarmAttached: {
      const swarm = event.payload as ISwarmAttachedPayload;
      return {
        icon: 'attack',
        actor: unit(swarm.unitId),
        text: 'Swarm',
        target: unit(swarm.targetUnitId),
        result:
          rollComparison(swarm.rollTotal, swarm.targetNumber).trim() ||
          undefined,
      };
    }
    case GameEventType.SwarmDamage: {
      const swarm = event.payload as ISwarmDamagePayload;
      return {
        icon: 'damage',
        actor: unit(swarm.unitId),
        text: 'Swarm',
        target: unit(swarm.targetUnitId),
        result: damageAt(swarm.damage, swarm.locationLabel),
      };
    }
    case GameEventType.SwarmDismounted: {
      const swarm = event.payload as ISwarmDismountedPayload;
      return {
        icon: 'status',
        actor: unit(swarm.unitId),
        text: 'Swarm ended',
        target: unit(swarm.targetUnitId),
        result: [
          DISMOUNTED_BY[swarm.cause],
          swarm.dismountDamage > 0 ? `${swarm.dismountDamage} damage` : '',
        ]
          .filter(Boolean)
          .join(', '),
      };
    }
    case GameEventType.LegAttackResolved: {
      const leg = event.payload as ILegAttackResolvedPayload;
      if (typeof leg.hit !== 'boolean') return undefined;
      return {
        icon: leg.hit ? 'attack' : 'miss',
        actor: unit(leg.unitId),
        text: 'Leg attack',
        target: unit(leg.targetUnitId),
        result: leg.hit ? damageAt(leg.damage, leg.hitLocation) : 'Miss',
        muted: !leg.hit,
      };
    }
    default:
      return undefined;
  }
}

/** A damage run's own words: criticals in the line, damage and wound at the
 * right edge. */
function aftermathParts(
  after: IAftermath,
  lead: readonly string[],
  extraDamage?: string,
): Pick<RowParts, 'text' | 'result'> {
  return {
    text: [...lead, ...after.notes].join(' · '),
    result:
      [after.damage ?? extraDamage, after.wounds && `Pilot hit ${after.wounds}`]
        .filter(Boolean)
        .join(' · ') || undefined,
  };
}

/**
 * One fall as one row: the hexes moved before it, its damage by place, what
 * that broke and the pilot's wound. `stop` is the stopped move leading to it.
 */
function fallRow(
  events: readonly IGameEvent[],
  fell: number,
  stop: number | undefined,
): { readonly parts: Omit<RowParts, 'actor'>; readonly after: IAftermath } {
  const fall = events[fell].payload as IUnitFellPayload;
  const after = aftermath(events, fell + 1, fall.unitId);
  const moved =
    stop === undefined
      ? undefined
      : (events[stop].payload as IMovementInterruptedPayload).hexesMoved;
  // Older recordings carry the damage and wound on the fall alone.
  const woundToCome = events
    .slice(after.last + 1)
    .some(
      (event) =>
        event.type === GameEventType.PilotHit &&
        event.turn === events[fell].turn &&
        (event.payload as IPilotHitPayload).unitId === fall.unitId,
    );
  const wounds =
    after.wounds ??
    (fall.pilotDamage > 0 && !woundToCome ? `+${fall.pilotDamage}` : undefined);
  return {
    after,
    parts: {
      icon: 'movement',
      ...aftermathParts(
        { ...after, wounds },
        [
          finite(moved)
            ? `${STOPPED.fall} ${plural(moved!, 'hex', 'hexes')}`
            : 'Fell',
        ],
        finite(fall.fallDamage) && fall.fallDamage > 0
          ? `${fall.fallDamage} damage`
          : undefined,
      ),
    },
  };
}

/** A fall, a slide or a move's damage as one row, starting at `index`. */
export function aftermathRow(
  events: readonly IGameEvent[],
  index: number,
  unitOf: (id: unknown) => IReplayLogUnit | undefined,
): IRunRow | undefined {
  const event = events[index];
  const unitId = (event.payload as { readonly unitId?: unknown } | undefined)
    ?.unitId;
  if (typeof unitId !== 'string') return undefined;
  const actor = unitOf(unitId);
  const stopped = event.type === GameEventType.MovementInterrupted;
  const fell =
    event.type === GameEventType.UnitFell
      ? index
      : stopped
        ? fallAfter(events, index)
        : undefined;
  if (fell !== undefined) {
    const stop = fell === index ? undefined : index;
    const { parts, after } = fallRow(events, fell, stop);
    return {
      index: fell,
      last: Math.max(fell, after.last),
      parts: { ...parts, actor },
      told: [...(stop === undefined ? [] : [stop]), fell, ...after.told],
    };
  }
  if (stopped) {
    const { cause, hexesMoved } = event.payload as IMovementInterruptedPayload;
    if (cause !== 'skid' && cause !== 'sideslip') return undefined;
    const after = aftermath(events, index + 1, unitId);
    if (after.last <= index) return undefined;
    const hexes = finite(hexesMoved)
      ? ` ${plural(hexesMoved, 'hex', 'hexes')}`
      : '';
    return {
      index,
      last: after.last,
      parts: {
        icon: 'movement',
        actor,
        ...aftermathParts(after, [`${STOPPED[cause]}${hexes}`]),
      },
      told: [index, ...after.told],
    };
  }
  if (!isMoveDamage(event)) return undefined;
  const after = aftermath(events, index, unitId);
  // One hit keeps its ordinary damage row.
  if (after.told.length < 2) return undefined;
  return {
    index,
    last: after.last,
    parts: {
      icon: 'damage',
      actor,
      ...aftermathParts(after, ['Damaged']),
    },
    told: after.told,
  };
}
