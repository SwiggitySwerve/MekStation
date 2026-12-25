/**
 * Combat Statistics Projection Functions
 * Aggregate combat statistics from game events.
 */

import type {
  ITransferDamagePayload,
  IUnitEjectedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import {
  type CombatLocation,
  GameEventType,
  getTransferCombatLocation,
  type IGameEvent,
  type IPhysicalAttackResolvedPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { strikesNobody } from './chainWhipHold';
import {
  getAttackResolvedPayload,
  getDamageAppliedPayload,
  getUnitDestroyedPayload,
} from './eventPayloads';

/**
 * Matrix key for damage with no attributable source. The key is kept for
 * compatibility with existing consumers; the UI labels it "Unattributed"
 * because a missing source does not prove self or environment damage.
 */
export const UNATTRIBUTED_DAMAGE_SOURCE = 'Self/Environment';

/**
 * How a DamageApplied event's source was determined.
 */
export enum DamageCreditBasis {
  /** The event named its source (`sourceUnitId`). Always wins. */
  Explicit = 'explicit',
  /** A sourceless event that belongs to the landed hit recorded before it. */
  InferredFromAttack = 'inferred-from-attack',
  /** No explicit source and no reliable attack association. */
  Unattributed = 'unattributed',
}

/**
 * Source credit for one DamageApplied event.
 */
export interface IDamageCredit {
  readonly targetId: string;
  /** Without what carried on into the next location, which has its own event. */
  readonly damage: number;
  readonly sourceUnitId: string | undefined;
  readonly basis: DamageCreditBasis;
}

export interface IDamageMatrix {
  readonly matrix: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly totalDealt: ReadonlyMap<string, number>;
  readonly totalReceived: ReadonlyMap<string, number>;
  /** Portion of each source's `totalDealt` credited by inference. */
  readonly inferredDealt: ReadonlyMap<string, number>;
  /** Sum of inferred credit across all sources. */
  readonly inferredTotal: number;
  /** Damage left under {@link UNATTRIBUTED_DAMAGE_SOURCE}. */
  readonly unattributedTotal: number;
}

export interface IKillCredit {
  readonly killerId: string | undefined;
  readonly victimId: string;
  readonly turn: number;
  /** Sequence of the UnitDestroyed event, else of the ejection. */
  readonly sequence: number;
  /** `ejection` when the pilot left a unit that nothing destroyed. */
  readonly cause: IUnitDestroyedPayload['cause'] | 'ejection';
}

interface IUnitPerformance {
  readonly unitId: string;
  readonly damageDealt: number;
  readonly damageReceived: number;
  readonly kills: number;
  readonly survived: boolean;
}

/** What a landed hit does to its target before anything else happens to it. */
const CONSEQUENCE_EVENT_TYPES: ReadonlySet<GameEventType> = new Set([
  GameEventType.DamageApplied,
  GameEventType.LocationDestroyed,
  GameEventType.TransferDamage,
  GameEventType.CriticalHit,
  GameEventType.CriticalHitResolved,
  GameEventType.ComponentDestroyed,
  GameEventType.AmmoExplosion,
  GameEventType.AmmoConsumed,
  GameEventType.PilotHit,
  GameEventType.UnitEjected,
  GameEventType.PSRTriggered,
  GameEventType.MotiveDamaged,
  GameEventType.MotivePenaltyApplied,
  GameEventType.VehicleImmobilized,
  GameEventType.TurretLocked,
  GameEventType.VehicleCrewStunned,
  GameEventType.VTOLCrashCheck,
  GameEventType.TrooperKilled,
  GameEventType.SquadEliminated,
]);

/** The landed hit whose consequences are still being recorded. */
interface IOpenHit {
  readonly attackerId: string | undefined;
  readonly targetId: string;
  readonly turn: number;
  /** Older logs file kick damage under the weapon phase, so a kick has none. */
  readonly phase: IGameEvent['phase'] | undefined;
  /** An explosion's own damage has no attacker, though the kill still does. */
  readonly exploded: boolean;
  /** Who dealt the latest blow; an event that names its source replaces it. */
  readonly lastBlowBy: string | undefined;
}

function eventUnitId(event: IGameEvent): unknown {
  return (event.payload as { readonly unitId?: unknown } | undefined)?.unitId;
}

function openHit(event: IGameEvent): IOpenHit | undefined {
  const shot = getAttackResolvedPayload(event);
  const strike =
    event.type === GameEventType.PhysicalAttackResolved
      ? (event.payload as IPhysicalAttackResolvedPayload)
      : null;
  const attack = shot ?? strike;
  if (!attack?.hit || (strike && strikesNobody(strike))) return undefined;
  return {
    attackerId: attack.attackerId,
    targetId: attack.targetId,
    turn: event.turn,
    phase: shot ? event.phase : undefined,
    exploded: false,
    lastBlowBy: attack.attackerId,
  };
}

function isAttackResult(event: IGameEvent): boolean {
  return (
    event.type === GameEventType.AttackResolved ||
    event.type === GameEventType.PhysicalAttackResolved
  );
}

function continuesHit(event: IGameEvent, hit: IOpenHit): boolean {
  return (
    eventUnitId(event) === hit.targetId &&
    event.turn === hit.turn &&
    (hit.phase === undefined || event.phase === hit.phase)
  );
}

/**
 * How much of a DamageApplied event is recorded again by the next location's
 * event. Weapon hits record the transfer; physical hits only record the next
 * location, where less damage arrives unless the first was already gone.
 */
function damageCarriedOn(
  events: readonly IGameEvent[],
  index: number,
  lostLocations: ReadonlySet<string>,
): number {
  const payload = getDamageAppliedPayload(itemAt(events, index));
  if (!payload?.locationDestroyed) return 0;
  const next = getTransferCombatLocation(payload.location as CombatLocation);
  if (!next) return 0;
  for (const event of events.slice(index + 1)) {
    if (eventUnitId(event) !== payload.unitId) return 0;
    if (event.type === GameEventType.LocationDestroyed) continue;
    if (event.type === GameEventType.TransferDamage) {
      const { damage } = event.payload as ITransferDamagePayload;
      return Number.isFinite(damage) ? Math.min(damage, payload.damage) : 0;
    }
    const following = getDamageAppliedPayload(event);
    if (following?.location !== next) return 0;
    const alreadyLost = lostLocations.has(
      `${payload.unitId}:${payload.location}`,
    );
    return following.damage < payload.damage ||
      (alreadyLost && following.damage === payload.damage)
      ? following.damage
      : 0;
  }
  return 0;
}

interface ICombatCredits {
  readonly damage: readonly IDamageCredit[];
  readonly kills: readonly IKillCredit[];
}

/**
 * The one rule for who dealt damage and who gets a kill.
 *
 * An event that names its source or killer always wins. Otherwise the credit
 * goes to the attacker of the landed weapon or physical hit the event belongs
 * to: same target, same turn, with only that hit's own consequences recorded
 * in between. A miss, another attack, a fall, heat or a new phase ends it, and
 * later damage or destruction has no known source. Ammunition set off by a hit
 * is that attacker's kill, but the explosion's damage is nobody's.
 *
 * Damage that carries into the next location is counted there, not twice, and
 * a unit is destroyed once however often an old log repeats it.
 *
 * A unit is also lost when its pilot ejects (TWGameManager.java:30278). A seat
 * that fires by itself during a hit is that hit's kill; an order gives nobody
 * one, since MegaMek removes the unit without `creditKill`. If the unit is
 * destroyed afterwards it stays one loss, with the killer it already had; a
 * destruction may still name one when the ejection had none.
 */
function projectCombatCredits(events: readonly IGameEvent[]): ICombatCredits {
  const damage: IDamageCredit[] = [];
  const kills = new Map<string, IKillCredit>();
  const destroyed = new Set<string>();
  const lostLocations = new Set<string>();
  let hit: IOpenHit | undefined;

  for (const [index, event] of events.entries()) {
    if (isAttackResult(event)) {
      hit = openHit(event);
      continue;
    }

    const loss = getUnitDestroyedPayload(event);
    if (loss) {
      if (destroyed.has(loss.unitId)) continue;
      destroyed.add(loss.unitId);
      const killer =
        loss.killerUnitId ??
        (hit && continuesHit(event, hit) ? hit.lastBlowBy : undefined);
      kills.set(loss.unitId, {
        killerId:
          kills.get(loss.unitId)?.killerId ??
          (killer === loss.unitId ? undefined : killer),
        victimId: loss.unitId,
        turn: event.turn,
        sequence: event.sequence,
        cause: loss.cause,
      });
      continue;
    }

    if (
      hit &&
      !(CONSEQUENCE_EVENT_TYPES.has(event.type) && continuesHit(event, hit))
    )
      hit = undefined;
    if (hit && event.type === GameEventType.AmmoExplosion)
      hit = { ...hit, exploded: true };

    if (event.type === GameEventType.UnitEjected) {
      const { unitId, reason } = event.payload as IUnitEjectedPayload;
      if (!kills.has(unitId))
        kills.set(unitId, {
          killerId:
            reason === 'automatic' && hit?.lastBlowBy !== unitId
              ? hit?.lastBlowBy
              : undefined,
          victimId: unitId,
          turn: event.turn,
          sequence: event.sequence,
          cause: 'ejection',
        });
      continue;
    }

    const payload = getDamageAppliedPayload(event);
    if (!payload) continue;

    const inferred = hit && !hit.exploded ? hit.attackerId : undefined;
    const basis =
      payload.sourceUnitId !== undefined
        ? DamageCreditBasis.Explicit
        : inferred !== undefined
          ? DamageCreditBasis.InferredFromAttack
          : DamageCreditBasis.Unattributed;
    const sourceUnitId = payload.sourceUnitId ?? inferred;
    damage.push({
      targetId: payload.unitId,
      damage: payload.damage - damageCarriedOn(events, index, lostLocations),
      sourceUnitId,
      basis,
    });
    if (payload.locationDestroyed)
      lostLocations.add(`${payload.unitId}:${payload.location}`);

    if (payload.sourceUnitId !== undefined) {
      hit = hit
        ? { ...hit, lastBlowBy: payload.sourceUnitId }
        : {
            // A redirected or native hit: later damage here still needs its
            // own source, but the unit it destroys is this source's kill.
            attackerId: undefined,
            targetId: payload.unitId,
            turn: event.turn,
            phase: event.phase,
            exploded: false,
            lastBlowBy: payload.sourceUnitId,
          };
    }
  }

  return { damage, kills: Array.from(kills.values()) };
}

/** The credit of each DamageApplied event, looked up by the event. */
export function damageCreditsByEvent(
  events: readonly IGameEvent[],
): ReadonlyMap<IGameEvent, IDamageCredit> {
  const applied = events.filter(
    (event) => event.type === GameEventType.DamageApplied,
  );
  const credits = projectCombatCredits(events).damage;
  return new Map(applied.map((event, i) => [event, itemAt(credits, i)]));
}

/** Every DamageApplied event with its source; see {@link projectCombatCredits}. */
export function projectDamageCredits(
  events: readonly IGameEvent[],
): readonly IDamageCredit[] {
  return projectCombatCredits(events).damage;
}

export function projectDamageMatrix(
  events: readonly IGameEvent[],
): IDamageMatrix {
  const matrix = new Map<string, Map<string, number>>();
  const totalDealt = new Map<string, number>();
  const totalReceived = new Map<string, number>();
  const inferredDealt = new Map<string, number>();
  let inferredTotal = 0;
  let unattributedTotal = 0;

  for (const credit of projectDamageCredits(events)) {
    const sourceId = credit.sourceUnitId ?? UNATTRIBUTED_DAMAGE_SOURCE;
    const { targetId, damage } = credit;

    if (credit.basis === DamageCreditBasis.InferredFromAttack) {
      inferredDealt.set(sourceId, (inferredDealt.get(sourceId) ?? 0) + damage);
      inferredTotal += damage;
    } else if (credit.basis === DamageCreditBasis.Unattributed) {
      unattributedTotal += damage;
    }

    if (!matrix.has(sourceId)) {
      matrix.set(sourceId, new Map());
    }
    const sourceMap = matrix.get(sourceId)!;
    sourceMap.set(targetId, (sourceMap.get(targetId) ?? 0) + damage);

    totalDealt.set(sourceId, (totalDealt.get(sourceId) ?? 0) + damage);
    totalReceived.set(targetId, (totalReceived.get(targetId) ?? 0) + damage);
  }

  return {
    matrix: new Map(
      Array.from(matrix.entries()).map(([key, value]) => [key, new Map(value)]),
    ),
    totalDealt: new Map(totalDealt),
    totalReceived: new Map(totalReceived),
    inferredDealt: new Map(inferredDealt),
    inferredTotal,
    unattributedTotal,
  };
}

/**
 * Heat that hits put on each unit, as the hits record it. A unit takes only so
 * much of it a turn, so its own heat can have risen by less.
 */
export function projectHeatFromHits(
  events: readonly IGameEvent[],
): ReadonlyMap<string, number> {
  const heat = new Map<string, number>();
  for (const event of events) {
    const shot = getAttackResolvedPayload(event);
    if (shot?.hit && shot.targetHeat)
      heat.set(shot.targetId, (heat.get(shot.targetId) ?? 0) + shot.targetHeat);
  }
  return heat;
}

/** Every destroyed or abandoned unit once, with its killer when the log shows one. */
export function projectKillCredits(
  events: readonly IGameEvent[],
): readonly IKillCredit[] {
  return projectCombatCredits(events).kills;
}

/** What every unit in the log dealt, took and destroyed. */
export function projectUnitPerformances(
  events: readonly IGameEvent[],
): ReadonlyMap<string, IUnitPerformance> {
  const performances = new Map<string, IUnitPerformance>();
  const add = (unitId: string, change: Partial<IUnitPerformance>) => {
    const row = performances.get(unitId) ?? NO_PERFORMANCE(unitId);
    performances.set(unitId, {
      unitId,
      damageDealt: row.damageDealt + (change.damageDealt ?? 0),
      damageReceived: row.damageReceived + (change.damageReceived ?? 0),
      kills: row.kills + (change.kills ?? 0),
      survived: row.survived && change.survived !== false,
    });
  };
  const { damage, kills } = projectCombatCredits(events);
  for (const credit of damage) {
    if (credit.sourceUnitId !== undefined)
      add(credit.sourceUnitId, { damageDealt: credit.damage });
    add(credit.targetId, { damageReceived: credit.damage });
  }
  for (const { killerId, victimId } of kills) {
    if (killerId !== undefined) add(killerId, { kills: 1 });
    add(victimId, { survived: false });
  }
  return performances;
}

const NO_PERFORMANCE = (unitId: string): IUnitPerformance => ({
  unitId,
  damageDealt: 0,
  damageReceived: 0,
  kills: 0,
  survived: true,
});

export function projectUnitPerformance(
  events: readonly IGameEvent[],
  unitId: string,
): IUnitPerformance {
  return projectUnitPerformances(events).get(unitId) ?? NO_PERFORMANCE(unitId);
}
